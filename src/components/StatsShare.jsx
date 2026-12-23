import { useEffect, useMemo, useState } from 'react';
import { Sheet, Button, Alert, useToast } from './ui';
import { copyText } from '../lib/callup';
import { SHARE_COLUMNS, drawStatsImage, statsText, sortLabel } from '../lib/statsShare';

/**
 * Le statistiche dei giocatori da mandare alla squadra: anteprima
 * dell'immagine (per WhatsApp), con le colonne da tenere, e lo stesso in
 * testo. L'immagine si prepara all'apertura, così «Condividi» parte subito
 * (sul telefono la condivisione va fatta dal tocco, senza attese).
 */
export default function StatsShare({ rows, totals, matches, sortKey, club, onClose }) {
  const toast = useToast();
  const [keys, setKeys] = useState(() => SHARE_COLUMNS.map((c) => c.key));
  const [blob, setBlob] = useState(null);
  const [url, setUrl] = useState(null);
  const [error, setError] = useState('');
  const cols = useMemo(() => SHARE_COLUMNS.filter((c) => keys.includes(c.key)), [keys]);
  // Il logo caricato dalla società (come nella barra in alto), altrimenti quello dell'app.
  const opts = { rows, cols, totals, teamName: [club.clubName || club.teamName, club.clubName && club.teamName].filter(Boolean).join(' · '), season: club.season, matches, sortKey, logo: [club.logoUrl, '/logo.png'] };

  useEffect(() => {
    let alive = true, made = null;
    setError('');
    drawStatsImage(opts).then((b) => {
      if (!alive) return;
      made = URL.createObjectURL(b);
      setBlob(b); setUrl(made);
    }).catch((e) => { if (alive) { setBlob(null); setUrl(null); setError(e.message || 'Immagine non creata.'); } });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols, rows, sortKey]);

  const day = new Date().toISOString().slice(0, 10);
  const fileName = `statistiche-${String(club.season || 'stagione').replace(/\W+/g, '-')}-${day}.png`;
  const file = blob ? new File([blob], fileName, { type: 'image/png' }) : null;
  const canShareFile = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));

  const share = async () => {
    try { await navigator.share({ files: [file], title: 'Statistiche giocatori' }); }
    catch (e) { if (e?.name !== 'AbortError') toast('Condivisione non riuscita: scarica l\'immagine e mandala dal telefono', 'error'); }
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };
  const copy = async () => {
    const ok = await copyText(statsText(opts));
    toast(ok ? 'Testo copiato: incollalo nel gruppo' : 'Copia non riuscita', ok ? undefined : 'error');
  };
  const toggle = (k) => setKeys((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : SHARE_COLUMNS.map((c) => c.key).filter((x) => x === k || ks.includes(x))));

  return (
    <Sheet title="Manda alla squadra" onClose={onClose}>
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginTop: 0 }}>
        La tabella dei giocatori in ordine di {sortLabel(sortKey)}, come nella pagina (per cambiare ordine tocca un'intestazione).
        Scegli le colonne da mandare:
      </p>
      <div className="chiprow" style={{ flexWrap: 'wrap' }}>
        {SHARE_COLUMNS.map((c) => (
          <button key={c.key} className={`chip ${keys.includes(c.key) ? 'chip--on' : ''}`} aria-pressed={keys.includes(c.key)}
            onClick={() => toggle(c.key)} style={{ minHeight: 36, padding: '6px 12px' }}>
            {c.key === 'ammTot' ? 'Ammonizioni' : c.key === 'espTot' ? 'Espulsioni' : c.key === 'att' ? 'Allenamenti' : c.key === 'appearances' ? 'Presenze' : c.key === 'minutes' ? 'Minuti' : 'Gol'}
          </button>
        ))}
      </div>

      {/* I pulsanti prima dell'anteprima: l'immagine è lunga e non si deve scorrere per mandarla. */}
      <div className="btnrow" style={{ margin: '4px 0 12px' }}>
        {canShareFile && <Button icon="send" onClick={share}>Condividi</Button>}
        <Button icon="down" variant={canShareFile ? 'secondary' : 'primary'} disabled={!url} onClick={download}>Scarica immagine</Button>
        <Button icon="clip" variant="secondary" onClick={copy}>Copia testo</Button>
      </div>

      {error && <Alert level="warn">{error}</Alert>}
      {url ? (
        <img src={url} alt="Anteprima delle statistiche da mandare" style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 10, display: 'block' }} />
      ) : !error && <p style={{ fontSize: 'var(--fs-small)' }}>Preparo l'immagine…</p>}

      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginBottom: 0 }}>
        «Condividi» apre WhatsApp e le altre app del telefono. Si mandano solo i numeri della tabella: nessun dato sanitario né contatto.
      </p>
    </Sheet>
  );
}
