import { useEffect, useState } from 'react';
import { Card, Button, Alert, useToast } from './ui';
import Icon from './Icon';
import { pushStatus, enablePush, disablePush, sendTestPush, pushServerReady } from '../lib/push';

const DISMISS_KEY = 'sm-push-banner-dismissed';

const HINT = {
  'ios-home': 'Su iPhone le notifiche arrivano solo se l\'app è sulla schermata Home: in Safari tocca Condividi → «Aggiungi a Home», poi apri l\'app da lì e torna qui.',
  unsupported: 'Questo browser non supporta le notifiche. Prova con Chrome su Android o con l\'app aggiunta alla Home su iPhone.',
  denied: 'Le notifiche sono bloccate per questo sito: riattivale dalle impostazioni del browser o del telefono, poi ricarica la pagina.'
};

/** Il preparatore riceve solo gli avvisi sugli allenamenti. */
export const TRAINER_PUSH = 'Ricevi un avviso quando un allenamento viene aggiunto, spostato o annullato.';

/**
 * Attivazione delle notifiche sul telefono. `compact` è il richiamo in home,
 * che si nasconde una volta attivate o se l'utente lo chiude.
 * `text` sostituisce la descrizione di cosa arriva; `admin` aggiunge cosa
 * sistemare sul server, che agli altri non serve.
 */
export default function PushCard({ compact = false, staff = true, text = '', titolo = 'Attiva le notifiche', admin = false }) {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });

  const [serverReady, setServerReady] = useState(true);
  useEffect(() => { pushStatus().then(setStatus).catch(() => setStatus('unsupported')); }, []);
  useEffect(() => { if (!compact) pushServerReady().then(setServerReady); }, [compact]);

  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message || 'Operazione non riuscita', 'error'); }
    setStatus(await pushStatus().catch(() => status));
    setBusy(false);
  };

  if (!status) return null;
  const what = text || (staff
    ? 'Ricevi un avviso quando qualcuno dello staff salva convocazioni, partite, presenze, formazioni e schede gara.'
    : 'Ricevi un avviso per convocazioni, partite, risultati e allenamenti.');

  if (compact) {
    if (dismissed || status === 'on' || status === 'unsupported' || status === 'denied') return null;
    return (
      <div className="lista">
        <div className="prow" style={{ flexWrap: 'wrap', cursor: 'default' }}>
          <Icon name="bell" />
          <span className="prow__body" style={{ flexBasis: '60%' }}>
            <span className="prow__name">{titolo}</span>
            <span className="prow__meta"><span>{status === 'ios-home' ? HINT['ios-home'] : what}</span></span>
          </span>
          <div className="btnrow" style={{ marginLeft: 'auto' }}>
            <Button size="sm" variant="ghost" onClick={() => { setDismissed(true); try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignorabile */ } }}>Non ora</Button>
            {status === 'off' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(enablePush, 'Notifiche attivate')}>Attiva</Button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <Card title="Notifiche sul telefono">
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginTop: 0 }}>{what} Vale per questo dispositivo.</p>
      {HINT[status] && <Alert level={status === 'denied' ? 'warn' : 'info'}>{HINT[status]}</Alert>}
      {!serverReady && status !== 'unsupported' && (
        <Alert level="warn">
          Le notifiche non sono ancora attive{admin ? <>: in Cloudflare manca il segreto <b>VAPID_PRIVATE_KEY</b></> : ' per la squadra'}.
          {status === 'on' ? ' Questo telefono è già iscritto: le notifiche arriveranno appena il server sarà pronto.' : ''}
        </Alert>
      )}
      {status === 'off' && <Button disabled={busy} onClick={() => run(enablePush, 'Notifiche attivate')}>Attiva su questo telefono</Button>}
      {status === 'on' && (
        <div className="btnrow">
          <Button variant="secondary" disabled={busy || !serverReady} onClick={() => run(sendTestPush, 'Notifica di prova inviata')}>Invia una prova</Button>
          <Button variant="ghost" disabled={busy} onClick={() => run(disablePush, 'Notifiche disattivate')}>Disattiva</Button>
        </div>
      )}
    </Card>
  );
}
