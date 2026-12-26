import { useEffect, useState } from 'react';
import { auth } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import { audit } from '../../lib/db';
import { downloadJson } from '../../lib/activityExport';
import { readForMove, planMove, countMove, copyOf, applyMove, missingAfterMove, restoreCopy, newRulesActive } from '../../lib/riservati';
import { Card, Button, Badge, Alert, ConfirmDialog, useToast } from './ui';
import { errorText } from '../pages/Rosa';

const LABELS = {
  infortuni: ['infortuni', 'li leggeranno solo amministratore e allenatore'], contatti: ['contatti dei giocatori', 'solo amministratore, allenatore e dirigente accompagnatore'],
  presenze: ['motivi delle assenze', 'solo lo staff, e ognuno i propri'], note: ['note tecniche sulle gare', 'solo staff e direttore sportivo'], motivazioni: ['motivazioni del mister', 'solo lo staff']
};

/**
 * Lo spostamento dei dati riservati, un passo alla volta: controllo, copia,
 * spostamento, regole. Finché ci sono dati da spostare i giocatori possono
 * leggerli dal database, anche se l'app non li mostra.
 */
export default function DatiRiservati() {
  const { user } = useAuth();
  const toast = useToast();
  const [plan, setPlan] = useState(null);
  const [rules, setRules] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState('');
  const [copy, setCopy] = useState(null);

  // Non azzera l'errore: dopo uno spostamento o un ripristino andato male deve restare a schermo.
  const check = async () => {
    try { setPlan(planMove(await readForMove())); } catch (e) { setError(errorText(e)); }
    setRules(await newRulesActive());
  };
  useEffect(() => { check(); }, []);

  const counts = plan ? countMove(plan) : {};
  const project = auth.app.options.projectId;

  const save = () => {
    downloadJson(`dati-riservati-prima-${new Date().toISOString().slice(0, 10)}.json`, copyOf(plan, project));
    setCopied(true);
  };
  const move = async () => {
    setBusy('Sposto…'); setError('');
    try {
      await applyMove(plan, (n, tot) => setBusy(`Sposto… ${n} di ${tot}`));
      setBusy('Controllo…');
      const missing = await missingAfterMove(plan);
      await audit(user, 'data.move', 'riservati', { documenti: plan.length, mancanti: missing.length });
      if (missing.length) setError(`Spostamento finito, ma ${missing.length} documenti non risultano completi: ${missing.slice(0, 5).join(', ')}. Conserva la copia e non pubblicare ancora le regole.`);
      else toast('Dati spostati e ricontrollati');
    } catch (e) { setError(`${errorText(e)} Puoi ripetere: ciò che è già spostato resta a posto.`); }
    setBusy('');
    await check();
  };
  const restore = async () => {
    setBusy('Ripristino…'); setError('');
    try {
      const r = await restoreCopy(copy);
      await audit(user, 'data.restore', 'riservati', r);
      toast(`Ripristinati ${r.restored} documenti${r.gone ? `, ${r.gone} non esistono più` : ''}`);
    } catch (e) {
      setError(e.code === 'permission-denied' ? 'Le regole nuove impediscono il ritorno indietro: ripubblica prima quelle vecchie dalla Console Firebase (Regole → cronologia).' : errorText(e));
    }
    setBusy(''); setCopy(null);
    await check();
  };
  const pickCopy = async (file) => {
    if (!file) return;
    setError('');
    try {
      const data = JSON.parse(await file.text());
      if (data.kind !== 'settimo-dati-riservati') throw new Error();
      if (data.project !== project) { setError(`La copia viene da un altro progetto (${data.project}).`); return; }
      setCopy(data); setAsking('restore');
    } catch { setError('Il file scelto non è una copia dei dati riservati.'); }
  };

  return (
    <Card title="Dati riservati" action={plan && <Badge tone={plan.length ? 'orange' : 'green'}>{plan.length ? 'da spostare' : 'a posto'}</Badge>}>
      {error && <Alert level="error">{error}</Alert>}
      {!plan && !error && <p>Controllo…</p>}
      {plan && !plan.length && <Alert level="ok">Nessun dato riservato nei documenti che leggono i giocatori.</Alert>}
      {plan?.length > 0 && (
        <>
          <p>Questi dati sono ancora in documenti che ogni account attivo può leggere dal database:</p>
          <ul style={{ paddingLeft: 20 }}>
            {Object.entries(counts).map(([k, n]) => <li key={k}><b>{n}</b> con {LABELS[k][0]}: {LABELS[k][1]}</li>)}
            {plan.some((x) => !x.what.length) && <li>{plan.filter((x) => !x.what.length).length} con campi vuoti da togliere</li>}
          </ul>
          <ol style={{ paddingLeft: 20, display: 'grid', gap: 10 }}>
            <li>
              <Button size="sm" variant={copied ? 'ghost' : 'primary'} disabled={!!busy} onClick={save}>{copied ? '✓ Copia scaricata' : 'Scarica la copia di sicurezza'}</Button>
              <div><small>Serve per tornare indietro. Contiene dati di salute: conservala in un posto solo tuo.</small></div>
            </li>
            <li>
              <Button size="sm" disabled={!copied || !!busy} onClick={() => setAsking('move')}>{busy || `Sposta ${plan.length} documenti`}</Button>
              <div><small>Dura pochi secondi. Tieni aperta la pagina.</small></div>
            </li>
          </ol>
        </>
      )}
      {plan && (
        <div className="spread" style={{ marginTop: 12 }}>
          <span>Regole nuove di Firestore pubblicate</span>
          <Badge tone={rules ? 'green' : rules === false ? 'orange' : 'grey'}>{rules ? 'sì' : rules === false ? 'non ancora' : 'non verificabile'}</Badge>
        </div>
      )}
      {plan && !plan.length && rules === false && <Alert level="warn">Ultimo passo: pubblica le regole nuove dalla Console Firebase. Senza, le protezioni sul database restano quelle vecchie.</Alert>}
      {plan && (
        <details style={{ marginTop: 12 }}>
          <summary>Torna indietro</summary>
          <p><small>Rimette i dati com'erano nella copia scaricata. Se hai già pubblicato le regole nuove, prima ripubblica quelle vecchie.</small></p>
          <label className="btn btn--ghost btn--sm" style={{ cursor: 'pointer' }}>
            Scegli la copia
            <input type="file" accept="application/json,.json" hidden disabled={!!busy} onChange={(e) => { pickCopy(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </details>
      )}
      {asking === 'move' && (
        <ConfirmDialog title="Spostare i dati riservati?" confirmLabel="Sposta" onConfirm={move} onClose={() => setAsking('')}
          message={`${plan.length} documenti. I dati non si perdono: cambiano posto. Nell'app lo staff autorizzato li vede come prima.`} />
      )}
      {asking === 'restore' && copy && (
        <ConfirmDialog title="Tornare ai dati di prima?" destructive confirmLabel="Ripristina" onConfirm={restore} onClose={() => setAsking('')}
          message={`Copia del ${new Date(copy.createdAt).toLocaleString('it-IT')}, ${Object.keys(copy.docs).length} documenti. Infortuni e note tornano leggibili da ogni account attivo; le modifiche a questi campi fatte dopo la copia si perdono sulle schede.`} />
      )}
    </Card>
  );
}
