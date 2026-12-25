import { useMemo, useState } from 'react';
import { Alert, Button, Field, Select, Sheet } from './ui';
import Icon, { Cartellino } from './Icon';
import { playersByNumber } from '../lib/referto';
import { proposteOrologio, rigaPronta } from '../lib/orologio';

const TITOLO = { gol: 'Gol', sostituzione: 'Cambio', gialla: 'Ammonito', rossa: 'Espulso' };
const Segno = ({ type }) => (type === 'gialla' || type === 'rossa' ? <Cartellino tone={type === 'rossa' ? 'red' : 'yellow'} />
  : <Icon name={type === 'sostituzione' ? 'swap' : type === 'gol' ? 'ball' : 'shield'} size={20} />);

/**
 * Controllo di quello che arriva dall'orologio: ogni riga è già pronta, si apre
 * solo quella da correggere. Finché non si conferma non cambia niente.
 */
export default function OrologioReview({ codice, match, club, lineup, rosa, attuale, onApply, onClose }) {
  const byNumber = useMemo(() => playersByNumber(lineup?.numbers, [...(lineup?.starters || []), ...(lineup?.bench || [])]), [lineup]);
  // I nomi seguono la formazione: il telefono può mostrare prima quella vecchia che ha in memoria
  // e poi quella giusta. Restano ferme solo le righe corrette a mano.
  const [corretti, setCorretti] = useState({});
  const items = useMemo(() => proposteOrologio(codice.eventi, byNumber).map((x) => ({ ...x, ...corretti[x.key] })), [codice, byNumber, corretti]);
  const [via, setVia] = useState({});
  const [open, setOpen] = useState({});

  const update = (key, patch) => { setOpen((o) => ({ ...o, [key]: true })); setCorretti((c) => ({ ...c, [key]: { ...c[key], ...patch } })); };
  const scelti = items.filter((x) => !via[x.key]);
  const mancano = scelti.filter((x) => !rigaPronta(x)).length;
  const noi = scelti.filter((x) => x.type === 'gol').length;
  const loro = scelti.filter((x) => x.type === 'gol_subito').length;
  const fuori = match.home === false;
  const score = fuori ? { home: loro, away: noi } : { home: noi, away: loro };
  const diverso = attuale && (Number(attuale.home) !== score.home || Number(attuale.away) !== score.away);

  const nome = (id, n) => rosa.nomi[id] || `n. ${n}, da scegliere`;
  const pick = (value, onChange, n) => (
    <Select value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{`n. ${n}: scegli`}</option>
      {rosa.tutti.map((id) => <option key={id} value={id}>{rosa.numeri?.[id] ? `${rosa.numeri[id]} · ` : ''}{rosa.nomi[id]}</option>)}
    </Select>
  );
  const testo = (x) => (x.type === 'gol_subito' ? ['Gol subito', '']
    : x.og ? ['Autogol avversario', 'Gol per noi']
      : x.type === 'sostituzione' ? [nome(x.playerId, x.number), `entra ${nome(x.playerInId, x.inNumber)}`]
        : [nome(x.playerId, x.number), x.secondo ? 'Seconda ammonizione, espulso' : TITOLO[x.type]]);

  return (
    <Sheet title="Dall'orologio" onClose={onClose} footer={codice.prova
      ? <Button block variant="secondary" onClick={onClose}>Chiudi la prova</Button>
      : (
        <Button block disabled={mancano > 0} onClick={() => onApply({ items: scelti, score })}>
          {mancano > 0 ? `Scegli i nomi in ${mancano} rig${mancano === 1 ? 'a' : 'he'}` : `Inserisci nella scheda, ${score.home}-${score.away}`}
        </Button>
      )}>
      {codice.prova && <Alert level="info">È una prova dalla simulazione: guarda pure, non viene salvato niente.</Alert>}
      <p style={{ marginTop: 0 }}><b>{fuori ? match.opponent : club.clubName} {score.home}-{score.away} {fuori ? club.clubName : match.opponent}</b>. Controlla e correggi dove serve.</p>
      {diverso && <Alert level="warn">In scheda il risultato è {attuale.home}-{attuale.away}: se confermi diventa {score.home}-{score.away}.</Alert>}
      {mancano > 0 && !Object.keys(byNumber).length && <Alert level="warn">Manca la formazione con i numeri di maglia: compilala e inquadra di nuovo il codice, oppure scegli i nomi qui.</Alert>}
      {!items.length ? <p>Nessun evento segnato sull'orologio: si inserisce solo il risultato.</p> : (
        <div className="lista">
          {items.map((x) => {
            const [a, b] = testo(x);
            const conNomi = x.type !== 'gol_subito' && !x.og;
            const aperta = conNomi && (open[x.key] || !rigaPronta(x));
            return (
              <div key={x.key} className="prow" style={{ cursor: 'default', flexWrap: 'wrap', opacity: via[x.key] ? 0.55 : 1 }}>
                <label className="spunta"><input type="checkbox" checked={!via[x.key]} aria-label={`Inserisci: ${x.minute}′ ${a}`} onChange={(e) => setVia((v) => ({ ...v, [x.key]: !e.target.checked }))} /></label>
                <Segno type={x.type} />
                <span className="prow__body">
                  <span className="prow__name">{x.minute}{x.recupero ? `+${x.recupero}` : ''}′ {a}</span>
                  {b && <span className="prow__meta"><span>{b}</span></span>}
                </span>
                {conNomi && !aperta && <Button size="sm" variant="ghost" onClick={() => setOpen((o) => ({ ...o, [x.key]: true }))}>Correggi</Button>}
                {aperta && (
                  <div style={{ flex: '1 1 100%' }}>
                    {x.type === 'sostituzione' ? (
                      <div className="row2">
                        <Field label="Esce">{pick(x.playerId, (v) => update(x.key, { playerId: v }), x.number)}</Field>
                        <Field label="Entra">{pick(x.playerInId, (v) => update(x.key, { playerInId: v }), x.inNumber)}</Field>
                      </div>
                    ) : <Field label="Chi">{pick(x.playerId, (v) => update(x.key, { playerId: v }), x.number)}</Field>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p><small>Gli assist e le cause dei gol non stanno sull'orologio: si aggiungono dopo, dalla scheda.</small></p>
    </Sheet>
  );
}
