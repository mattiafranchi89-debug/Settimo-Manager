import { useEffect, useMemo, useState } from 'react';
import { Sheet, Button, Alert, useToast } from './ui';
import { matchReportModel, renderMatchReport, reportFileName, logoForPdf } from '../lib/matchReport';

const CHECK = { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 'var(--fs-small)' };

/**
 * La scheda gara in PDF: si sceglie cosa includere, poi si condivide (WhatsApp,
 * mail: dal telefono parte il menu di condivisione) o si scarica. Il file si
 * prepara all'apertura, così «Condividi» parte subito dal tocco.
 */
export default function MatchReportShare({ data, club, onClose }) {
  const toast = useToast();
  const hasNote = !!data.note?.trim();
  const hasCauses = data.events.some((e) => (e.type === 'gol' || e.type === 'gol_subito') && e.cause);
  const [includeNote, setIncludeNote] = useState(false);
  const [includeCauses, setIncludeCauses] = useState(true);
  const [logo, setLogo] = useState(undefined); // undefined: in caricamento; null: nessun logo usabile

  useEffect(() => {
    let alive = true;
    logoForPdf([club.logoUrl, '/logo.png']).then((l) => { if (alive) setLogo(l); }).catch(() => { if (alive) setLogo(null); });
    return () => { alive = false; };
  }, [club.logoUrl]);

  const model = useMemo(() => matchReportModel({ ...data, club, includeNote, includeCauses }), [data, club, includeNote, includeCauses]);
  const { file, error } = useMemo(() => {
    if (logo === undefined) return { file: null, error: '' };
    try {
      return { file: new File([renderMatchReport(model, { logo })], reportFileName(model), { type: 'application/pdf' }), error: '' };
    } catch (e) {
      return { file: null, error: e.message || 'PDF non creato.' };
    }
  }, [model, logo]);
  const canShareFile = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));

  const share = async () => {
    try { await navigator.share({ files: [file], title: `Scheda gara · ${model.teams.home} - ${model.teams.away}` }); }
    catch (e) { if (e?.name !== 'AbortError') toast('Condivisione non riuscita: scarica il PDF e mandalo dal telefono', 'error'); }
  };
  const download = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const kb = file ? Math.max(1, Math.round(file.size / 1024)) : null;
  const contents = [
    model.score ? `risultato ${model.score.home}-${model.score.away}` : 'risultato non inserito',
    model.starters.length ? `formazione${model.module ? ` (${model.module})` : ''} con minuti, cambi e cartellini` : 'senza formazione (non salvata)',
    model.timeline.length ? `cronologia di ${model.timeline.length} eventi` : null,
    model.mvp && 'migliore in campo',
    includeNote && hasNote && 'nota post-gara'
  ].filter(Boolean);

  return (
    <Sheet title="Scheda gara in PDF" onClose={onClose}>
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginTop: 0 }}>
        {model.teams.home} – {model.teams.away}: {contents.join(', ')}.
      </p>

      <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
        {hasCauses && (
          <label style={CHECK}>
            <input type="checkbox" checked={includeCauses} onChange={(e) => setIncludeCauses(e.target.checked)} />
            <span>Come sono nati i gol (contropiede, angolo…)</span>
          </label>
        )}
        <label style={hasNote ? CHECK : { ...CHECK, opacity: 0.55 }}>
          <input type="checkbox" checked={includeNote && hasNote} disabled={!hasNote} onChange={(e) => setIncludeNote(e.target.checked)} />
          <span>Nota post-gara {hasNote ? '(è una nota dello staff: includila solo se il PDF resta tra voi)' : '(non scritta)'}</span>
        </label>
      </div>

      <div className="btnrow" style={{ marginBottom: 8 }}>
        {canShareFile && <Button icon="send" onClick={share}>Condividi</Button>}
        <Button icon="down" variant={canShareFile ? 'secondary' : 'primary'} disabled={!file} onClick={download}>Scarica PDF</Button>
      </div>
      {error && <Alert level="error">{error}</Alert>}
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginBottom: 0 }}>
        {file ? `${file.name} · ${kb} KB. ` : 'Preparo il PDF… '}
        «Condividi» apre WhatsApp, la mail e le altre app del telefono. I minuti seguono titolari, cambi ed espulsioni registrati nella scheda.
      </p>
    </Sheet>
  );
}
