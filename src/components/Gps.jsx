import { useMemo, useState } from 'react';
import { runTransaction, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { doc, useClub, audit } from '../lib/db';
import { Alert, Button, Card, Empty, Field, Kpi, Select, Sheet, Textarea, useToast } from './ui';
import { capitalize, fmtShort, toDate } from '../lib/format';
import { loadable } from '../lib/srpe';
import { lunedi, carichiSettimana, CARICHI } from '../lib/lavagna';
import { MISURE, COLONNE, celleDaFile, celleDaTesto, leggi, nomiNoti, abbina, daSalvare, mediaSquadra, rispetto, quadro, giornoDi, SEDUTE_MINIME } from '../lib/gps';
import { errorText } from '../pages/Rosa';

const num = (v, d = 0) => (v == null ? '–' : v.toLocaleString('it-IT', { maximumFractionDigits: d, minimumFractionDigits: d }));
const GIORNO = 86400000;
const GIUDIZI = { sotto: 'sotto l\'obiettivo del giorno', giusto: 'in linea con il giorno', sopra: 'più del previsto per la vigilia' };

/**
 * I dati delle pettorine GPS, seduta per seduta: si importano dal file del loro
 * programma e si confrontano con l'obiettivo del giorno e con la settimana. Stanno
 * nel documento del carico (trainingLoad, campo `gps`): li leggono solo
 * amministratore, mister e preparatore, e li scrive chi compila il carico.
 * `eventi`: sedute e gare; `carichi`: i documenti del carico.
 */
export default function Gps({ eventi, carichi, rosa, user, scrive }) {
  const [scelta, setScelta] = useState(null);
  const [importa, setImporta] = useState(null);
  const conGps = useMemo(() => Object.fromEntries(carichi.filter((l) => l.gps?.giocatori).map((l) => [l.eventId || l.id, l])), [carichi]);
  const sedute = useMemo(() => eventi.filter((e) => e.type === 'training' && !e.cancelled && toDate(e.date)?.getTime() < Date.now())
    .sort((a, b) => toDate(b.date) - toDate(a.date)), [eventi]);
  // Le ultime due settimane, più le sedute più vecchie che hanno già i dati.
  const elenco = sedute.filter((s) => conGps[s.id] || Date.now() - toDate(s.date).getTime() < 14 * GIORNO).slice(0, 12);
  const sel = elenco.find((s) => s.id === scelta) || elenco.find((s) => conGps[s.id]) || elenco[0];
  const gps = sel && conGps[sel.id]?.gps;
  const nomi = useMemo(() => Object.fromEntries(rosa.map((p) => [p.id, p.fullName])), [rosa]);

  if (!sel) return <Card title="Dati GPS"><Empty title="Nessuna seduta svolta">Dopo il primo allenamento qui carichi i dati delle pettorine.</Empty></Card>;
  const settimana = eventi.filter((e) => e.type === 'training' && !e.cancelled && toDate(e.date) && lunedi(e.date) === lunedi(sel.date)).sort((a, b) => toDate(a.date) - toDate(b.date));
  const carico = carichiSettimana(settimana, eventi.filter((e) => e.type === 'match' && !e.cancelled && toDate(e.date)))[settimana.findIndex((s) => s.id === sel.id)] || 'medio';
  const media = gps && mediaSquadra(gps), esito = gps && rispetto(carico, media.mm);
  const q = quadro(carichi, sel.date);
  const righe = gps ? Object.entries(gps.giocatori).sort((a, b) => (nomi[a[0]] || '').localeCompare(nomi[b[0]] || '', 'it')) : [];
  const usate = Object.keys(MISURE).filter((k) => righe.some(([, x]) => x[k] != null));
  const segnalati = Object.entries(q).filter(([pid, p]) => p.segnali.length && nomi[pid]);
  const misurate = Object.keys(conGps).length;

  return (
    <>
      <div className="chiprow" role="group" aria-label="Sedute svolte">
        {elenco.map((s) => <button key={s.id} className={`chip ${s === sel ? 'chip--on' : ''}`} aria-pressed={s === sel} onClick={() => setScelta(s.id)}>{capitalize(fmtShort(s.date))}{conGps[s.id] ? ' ✓' : ''}</button>)}
      </div>
      <Card title={`GPS di ${fmtShort(sel.date)}`} action={gps && scrive ? <Button size="sm" variant="ghost" onClick={() => setImporta(sel)}>Ricarica</Button> : null}>
        <p style={{ color: 'var(--muted)', fontSize: 13.5, marginTop: 0 }}>{CARICHI[carico].label}.</p>
        {!gps ? (
          <Empty title="Ancora nessun dato" action={scrive && loadable(sel) ? <Button onClick={() => setImporta(sel)}>Carica il file GPS</Button> : null}>
            {!loadable(sel) ? 'Prima il mister segna le presenze di questa seduta: poi si caricano i dati.'
              : scrive ? 'Scarica il file dal programma delle pettorine (.csv o .xlsx) e caricalo qui.' : 'Li carica il preparatore o l\'amministratore.'}
          </Empty>
        ) : (
          <>
            <div className="grid grid--kpi" style={{ marginBottom: 12 }}>
              {usate.slice(0, 4).map((k) => <Kpi key={k} value={num(media[k], MISURE[k][2])} label={`${MISURE[k][0]}${MISURE[k][1] ? `, ${MISURE[k][1]}` : ''} in media`} accent={k === 'mm'} />)}
            </div>
            {esito && <Alert level={esito === 'giusto' ? 'ok' : 'warn'}>{num(media.mm)} metri al minuto: {GIUDIZI[esito]}.</Alert>}
            <div className="tablewrap"><table className="data">
              <thead><tr><th>Giocatore</th>{usate.map((k) => <th key={k}>{MISURE[k][0]}{MISURE[k][1] ? ` (${MISURE[k][1]})` : ''}</th>)}</tr></thead>
              <tbody>{righe.map(([pid, x]) => <tr key={pid}><td>{nomi[pid] || 'Non più in rosa'}</td>{usate.map((k) => <td key={k}>{num(x[k], MISURE[k][2])}</td>)}</tr>)}</tbody>
            </table></div>
          </>
        )}
      </Card>
      {gps && (
        <Card title="Chi tenere d'occhio">
          {misurate < SEDUTE_MINIME ? <p style={{ margin: 0 }}>I segnali partono dopo {SEDUTE_MINIME} sedute misurate: prima la velocità massima di ognuno non è affidabile. Finora {misurate}.</p>
            : segnalati.length ? <ul style={{ margin: 0, paddingLeft: 20 }}>{segnalati.map(([pid, p]) => <li key={pid} style={{ marginBottom: 6 }}><strong>{nomi[pid]}</strong>: {p.segnali.join('. ')}.</li>)}</ul>
              : <p style={{ margin: 0 }}>Nessun segnale: tutti hanno corso vicino al proprio massimo negli ultimi giorni.</p>}
          <div className="tablewrap" style={{ marginTop: 12 }}><table className="data">
            <thead><tr><th>Sette giorni</th><th>Sedute</th><th>Distanza (m)</th><th>Corsa veloce (m)</th><th>Sprint (m)</th><th>Suo massimo (km/h)</th></tr></thead>
            <tbody>{Object.entries(q).filter(([pid, p]) => p.settimana && nomi[pid]).sort((a, b) => b[1].hsr - a[1].hsr).map(([pid, p]) => <tr key={pid}><td>{nomi[pid]}</td><td>{p.settimana}</td><td>{num(p.d)}</td><td>{num(p.hsr)}</td><td>{num(p.spr)}</td><td>{p.v ? num(p.v, 1) : '–'}</td></tr>)}</tbody>
          </table></div>
          <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 0 }}>Sono indicazioni per il preparatore, non diagnosi. Contano solo gli allenamenti: le partite non ci sono ancora.</p>
        </Card>
      )}
      {importa && <ImportaGps key={importa.id} seduta={importa} rosa={rosa} noti={nomiNoti(carichi)} esiste={!!conGps[importa.id]} user={user} onClose={() => setImporta(null)} />}
    </>
  );
}

/** File o testo → colonne riconosciute, da correggere se serve → nomi abbinati → salva. */
function ImportaGps({ seduta, rosa, noti, esiste, user, onClose }) {
  const toast = useToast();
  const { club } = useClub();
  const [celle, setCelle] = useState(null);
  const [file, setFile] = useState('');
  const [testo, setTesto] = useState('');
  const [mappa, setMappa] = useState({});
  const [scelti, setScelti] = useState({});
  const [errore, setErrore] = useState('');
  const [salvo, setSalvo] = useState(false);
  const r = useMemo(() => (celle ? leggi(celle, { mappa, giorno: giornoDi(seduta) }) : null), [celle, mappa, seduta]);
  const righe = useMemo(() => (r ? abbina(r.righe, rosa, noti, scelti) : []), [r, rosa, noti, scelti]);
  const pronti = righe.filter((x) => x.pid);
  const usate = Object.keys(MISURE).filter((k) => righe.some((x) => x[k] != null));

  const apri = async (f) => {
    setErrore(''); setMappa({}); setScelti({});
    try { setCelle(await celleDaFile(f)); setFile(f.name); } catch (e) { setCelle(null); setErrore(e.message || 'File non leggibile.'); }
  };
  const scrivi = async (gps) => {
    setSalvo(true);
    try {
      const ref = doc(db, 'trainingLoad', seduta.id);
      // I voti RPE nello stesso documento non si toccano: se c'è già si aggiunge solo il campo gps.
      await runTransaction(db, async (tx) => {
        const c = await tx.get(ref);
        if (c.exists()) tx.update(ref, { gps });
        else tx.set(ref, { eventId: seduta.id, date: toDate(seduta.date), seasonId: club.season || '', minutes: null, players: {}, gps, updatedBy: user.uid, updatedByName: user.name || '', updatedAt: serverTimestamp() });
      });
      audit(user, 'gps.save', seduta.id, { giocatori: pronti.length }).catch(() => {});
      toast(`Dati GPS salvati: ${pronti.length} giocatori`);
      onClose();
    } catch (e) { toast(errorText(e), 'error'); setSalvo(false); }
  };
  const togli = async () => {
    setSalvo(true);
    try {
      await runTransaction(db, async (tx) => { const ref = doc(db, 'trainingLoad', seduta.id); const c = await tx.get(ref); if (c.exists()) tx.update(ref, { gps: deleteField() }); });
      toast('Dati GPS tolti'); onClose();
    } catch (e) { toast(errorText(e), 'error'); setSalvo(false); }
  };

  return (
    <Sheet title={`Carica GPS · ${fmtShort(seduta.date)}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>Dal programma delle pettorine scarica i dati della seduta in formato CSV o Excel, poi scegli il file.</p>
      <Field label="File della seduta"><input id="gps-file" type="file" accept=".csv,.txt,.xlsx,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) apri(f); }} /></Field>
      {!celle && (
        <details><summary>Oppure incolla la tabella</summary>
          <Textarea id="gps-testo" rows={5} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Copiata da Excel, con la riga dei titoli" />
          <Button size="sm" variant="secondary" disabled={!testo.trim()} onClick={() => { setErrore(''); setMappa({}); setScelti({}); setCelle(celleDaTesto(testo)); setFile('testo incollato'); }}>Leggi</Button>
        </details>
      )}
      {(errore || r?.errore) && <Alert level="error">{errore || r.errore}</Alert>}
      {r && !r.errore && (
        <>
          <Alert level={pronti.length ? 'info' : 'warn'}>{file}: {righe.length} giocatori letti, {pronti.length} riconosciuti.{r.piuRighe ? ' C\'erano più righe a testa: ho tenuto l\'intera seduta, o la somma delle parti.' : ''}</Alert>
          <details open={!usate.length}>
            <summary>Colonne riconosciute: {usate.map((k) => MISURE[k][0].toLowerCase()).join(', ') || 'nessuna'}</summary>
            <div className="row2">{Object.entries(COLONNE).map(([k, l]) => (
              <Field key={k} label={l}><Select value={r.mappa[k] ?? -1} onChange={(e) => setMappa((m) => ({ ...m, [k]: +e.target.value }))}
                options={[{ value: -1, label: 'Non c\'è' }, ...r.titoli.map((t, i) => ({ value: i, label: t || `Colonna ${i + 1}` }))]} /></Field>
            ))}</div>
          </details>
          <div className="tablewrap"><table className="data">
            <thead><tr><th>Nel file</th><th>Giocatore</th>{usate.map((k) => <th key={k}>{MISURE[k][0]}</th>)}</tr></thead>
            <tbody>{righe.map((x) => (
              <tr key={x.k}><td>{x.nome}</td>
                <td><Select aria-label={`Chi è ${x.nome}`} value={x.pid} style={{ minWidth: 150 }} onChange={(e) => setScelti((v) => ({ ...v, [x.k]: e.target.value }))}
                  options={[{ value: '', label: 'Non salvare' }, ...[...rosa].sort((a, b) => a.fullName.localeCompare(b.fullName, 'it')).map((p) => ({ value: p.id, label: p.fullName }))]} /></td>
                {usate.map((k) => <td key={k}>{num(x[k], MISURE[k][2])}</td>)}</tr>
            ))}</tbody>
          </table></div>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>Controlla due o tre numeri con il programma delle pettorine prima di salvare. Gli abbinamenti dei nomi restano per la prossima volta.</p>
        </>
      )}
      <div className="btnrow" style={{ marginTop: 12 }}>
        <Button disabled={!pronti.length || !usate.length || salvo} onClick={() => scrivi({ ...daSalvare(righe), file: file.slice(0, 120), by: user.name || '', byId: user.uid, at: new Date() })}>Salva {pronti.length || ''}</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
        {esiste && !celle && <Button variant="ghost" disabled={salvo} onClick={togli}>Togli i dati salvati</Button>}
      </div>
    </Sheet>
  );
}
