import { useMemo, useState } from 'react';
import { Alert, Button, Field, Input, Select, Sheet } from './ui';
import Icon, { Cartellino } from './Icon';
import { Minuto } from './SchedaFogli';
import { ourSide, playersByNumber, proposals } from '../lib/referto';
import { staffOptions, roleFromText } from '../lib/staffDiscipline';

/** Foto del referto: con la fotocamera (Android apre solo quella) o dalla galleria. */
export function RefertoButtons({ reading, onPhoto, done = false }) {
  return (
    <div className="btnrow">
      {[[done ? 'Rifai la foto' : 'Fotografa il referto', true, 'camera'], ['Dalla galleria', false, 'image']].map(([label, camera, icon]) => (
        <label key={label} className={`btn btn--${done ? 'secondary' : camera ? 'primary' : 'secondary'} ${done ? 'btn--sm' : ''}`} style={{ flex: '1 1 auto', cursor: reading ? 'wait' : 'pointer', opacity: reading ? 0.6 : 1 }}>
          <Icon name={icon} size={20} />{reading && camera ? 'Leggo il referto…' : label}
          <input type="file" accept="image/*" {...(camera ? { capture: 'environment' } : {})} disabled={reading} className="solo-lettori"
            onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      ))}
    </div>
  );
}

const TITOLO = { sostituzione: 'Cambio', gialla: 'Ammonito', rossa: 'Espulso', gol_subito: 'Gol subito' };
const Segno = ({ x }) => (x.type === 'sostituzione' ? <Icon name="swap" size={20} /> : x.type === 'gol_subito' ? <Icon name="ball" size={20} />
  : <Cartellino tone={x.type === 'rossa' || x.card === 'rossa' ? 'red' : 'yellow'} />);

/**
 * Controllo dei dati letti dalla foto: ogni riga è già pronta, si apre solo
 * quella da correggere. Quelle a cui manca un nome partono aperte.
 */
export default function RefertoReview({ data, match, club, lineup, rosa, onApply, onClose }) {
  const [side, setSide] = useState(() => ourSide(data, club.clubName, match));
  const byNumber = useMemo(() => playersByNumber(lineup?.numbers, [...(lineup?.starters || []), ...(lineup?.bench || [])]), [lineup]);
  const staff = useMemo(() => staffOptions(club), [club]);
  const [items, setItems] = useState(() => proposals(data, ourSide(data, club.clubName, match), byNumber, staffOptions(club)));
  const [include, setInclude] = useState({});
  const [open, setOpen] = useState({});
  const [score, setScore] = useState({ home: data.risultato?.ospitante ?? '', away: data.risultato?.ospitata ?? '' });

  const changeSide = (s) => { setSide(s); setItems(proposals(data, s, byNumber, staff)); setInclude({}); setOpen({}); };
  const update = (key, patch) => { setOpen((o) => ({ ...o, [key]: true })); setItems((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x))); };
  const isIn = (x) => include[x.key] ?? true;
  const ready = (x) => x.type === 'gol_subito' || (x.type === 'staff' ? !!x.staffName : x.playerId && (x.type !== 'sostituzione' || x.playerInId));
  const chosen = items.filter(isIn);
  const missing = chosen.filter((x) => !ready(x)).length;
  const other = side === 'ospitante' ? 'ospitata' : 'ospitante';
  const theirCards = [...(data.ammoniti?.[other] || []).map((a) => `${a.numero ?? '?'} ${a.nome || ''} ammonito`), ...(data.espulsi?.[other] || []).map((a) => `${a.numero ?? '?'} ${a.nome || ''} espulso`)];
  // Le sostituzioni decidono i minuti: se per noi non ne risulta nessuna va detto, non taciuto.
  const ourSubs = (data.sostituzioni?.[side] || []).length;
  const theirSubs = (data.sostituzioni?.[other] || []).length;

  const nome = (id) => rosa.nomi[id] || 'da scegliere';
  const pick = (value, onChange, n) => (
    <Select value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{n != null ? `n. ${n}: scegli` : 'Scegli…'}</option>
      {rosa.tutti.map((id) => <option key={id} value={id}>{rosa.numeri?.[id] ? `${rosa.numeri[id]} · ` : ''}{rosa.nomi[id]}</option>)}
    </Select>
  );
  const testo = (x) => (x.type === 'sostituzione' ? [nome(x.playerId), `entra ${nome(x.playerInId)}`]
    : x.type === 'gol_subito' ? ['Gol subito', 'Dal risultato: il minuto non è sul referto']
      : x.type === 'staff' ? [x.staffName, `Staff, ${x.card === 'rossa' ? 'espulso' : 'ammonito'}`] : [nome(x.playerId), TITOLO[x.type]]);

  return (
    <Sheet title="Controlla il referto" onClose={onClose} footer={
      <Button block disabled={missing > 0} onClick={() => onApply({ items: chosen, score })}>
        {missing > 0 ? `Scegli ${missing} giocator${missing === 1 ? 'e' : 'i'}` : 'Inserisci tutto'}
      </Button>
    }>
      <p style={{ marginTop: 0 }}>Letto dalla foto{data.data ? ` del ${data.data.split('-').reverse().join('/')}` : ''}. Controlla e correggi dove serve.</p>
      {data.dubbi?.length > 0 && <Alert level="warn">Da verificare: {data.dubbi.join(' · ')}</Alert>}
      {ourSubs === 0 && (
        <Alert level="warn">
          Nessun cambio letto per noi{theirSubs ? ` (${theirSubs} per gli avversari: controlla «Noi siamo»)` : ''}.
          Se sul referto ci sono, riprova con una foto dritta e ben illuminata, oppure aggiungili dalla scheda con «Cambi».
        </Alert>
      )}
      <div className="row2">
        <Field label={data.ospitante || 'Ospitante'}><Input type="number" min="0" value={score.home} onChange={(e) => setScore((s) => ({ ...s, home: e.target.value }))} /></Field>
        <Field label={data.ospitata || 'Ospitata'}><Input type="number" min="0" value={score.away} onChange={(e) => setScore((s) => ({ ...s, away: e.target.value }))} /></Field>
      </div>
      <Field label="Noi siamo">
        <div className="subtabs" style={{ margin: 0 }}>
          {[['ospitante', 'In casa'], ['ospitata', 'In trasferta']].map(([s, label]) => (
            <button key={s} type="button" className={`subtab ${side === s ? 'subtab--on' : ''}`} aria-pressed={side === s} onClick={() => changeSide(s)}>{label}</button>
          ))}
        </div>
      </Field>

      {items.length === 0 ? <p>Nessun cambio, ammonito o espulso per noi sul referto.</p> : (
        <div className="lista">
          {items.map((x) => {
            const [a, b] = testo(x);
            const aperta = open[x.key] || !ready(x);
            return (
              <div key={x.key} className="prow" style={{ cursor: 'default', flexWrap: 'wrap', opacity: isIn(x) ? 1 : 0.55 }}>
                <label className="spunta"><input type="checkbox" checked={isIn(x)} aria-label={`Inserisci: ${a}`} onChange={(e) => setInclude((v) => ({ ...v, [x.key]: e.target.checked }))} /></label>
                <Segno x={x} />
                <span className="prow__body">
                  <span className="prow__name">{x.minute != null ? `${x.minute}′ ` : ''}{a}</span>
                  <span className="prow__meta"><span>{b}</span></span>
                </span>
                {x.type !== 'gol_subito' && !aperta && <Button size="sm" variant="ghost" onClick={() => setOpen((o) => ({ ...o, [x.key]: true }))}>Correggi</Button>}
                {aperta && x.type !== 'gol_subito' && (
                  <div style={{ flex: '1 1 100%' }}>
                    <p style={{ margin: '0 0 8px' }}><small>Sul referto: {x.type === 'sostituzione' ? `esce ${x.number ?? '?'}, entra ${x.inNumber ?? '?'}, ${x.raw}` : x.type === 'staff' ? `${x.name}${x.qualifica ? `, ${x.qualifica}` : ''}` : `${x.number ?? '?'} ${x.name || ''}`}</small></p>
                    {x.type === 'sostituzione' && (
                      <div className="row2">
                        <Field label="Esce">{pick(x.playerId, (v) => update(x.key, { playerId: v }), x.number)}</Field>
                        <Field label="Entra">{pick(x.playerInId, (v) => update(x.key, { playerInId: v }), x.inNumber)}</Field>
                      </div>
                    )}
                    {(x.type === 'gialla' || x.type === 'rossa') && <Field label="Chi">{pick(x.playerId, (v) => update(x.key, { playerId: v }), x.number)}</Field>}
                    {x.type === 'staff' && (
                      <Field label="Chi">
                        <Select value={x.staffKey || ''}
                          onChange={(e) => {
                            const o = staff.find((p) => p.k === e.target.value);
                            update(x.key, o ? { staffKey: o.k, staffName: o.name, staffRole: o.role } : { staffKey: '', staffName: x.name, staffRole: roleFromText(x.qualifica) });
                          }}>
                          <option value="">{x.name} (come sul referto)</option>
                          {staff.map((o) => <option key={o.k} value={o.k}>{o.name} · {o.label}</option>)}
                        </Select>
                      </Field>
                    )}
                    <div className="spread"><span>Minuto{x.type === 'sostituzione' ? '' : ', se lo sai'}</span><Minuto value={x.minute} label={`Minuto: ${a}`} onChange={(m) => update(x.key, { minute: m })} /></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {theirCards.length > 0 && <p><small>Avversari, non salvati: {theirCards.join('; ')}.</small></p>}
      <p><small>I marcatori non sono sul referto: te li chiedo subito dopo. I cartellini allo staff contano per le sue diffide e squalifiche, non per i giocatori.</small></p>
    </Sheet>
  );
}
