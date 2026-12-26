import { Card } from './ui';
import { BAND_LABELS, keyPlayers } from '../../lib/scouting';

const fmt = (v) => String(v).replace('.', ',');
const has = (v) => v != null && v !== '';

/** Riga breve per l'anteprima di «Incolla da Tuttocampo». */
export function tcStatsSummary(s = {}) {
  const sum = (a) => (Array.isArray(a) ? a.reduce((x, y) => x + (y || 0), 0) : null);
  return [
    has(s.avgGoals) && `${fmt(s.avgGoals)} gol a partita`,
    (has(s.streakW) || has(s.streakD) || has(s.streakL)) && `serie massime ${s.streakW ?? '?'}V ${s.streakD ?? '?'}N ${s.streakL ?? '?'}P`,
    has(s.unbeaten) && `imbattuti al massimo per ${s.unbeaten}`,
    (has(s.penFor) || has(s.penAgainst)) && `rigori ${s.penFor ?? '?'} a favore, ${s.penAgainst ?? '?'} contro`,
    has(s.avgAge) && `età media ${fmt(s.avgAge)}`,
    (has(s.ptsHome) || has(s.ptsAway)) && `casa ${s.ptsHome ?? '?'} pt, trasferta ${s.ptsAway ?? '?'} pt`,
    s.halves?.for && `gol fatti ${s.halves.for.map((x) => x ?? '?').join(' + ')} (1° e 2° tempo)`,
    s.bands && `gol per fascia di minuti (${sum(s.bands.for) ?? '?'} fatti, ${sum(s.bands.against) ?? '?'} subiti)`,
    s.highlights?.length && `${s.highlights.length} cose in evidenza`,
    s.topScorers?.length && `capocannoniere ${s.topScorers.map((x) => `${x.name}${x.goals != null ? ` (${x.goals})` : ''}`).join(', ')}`
  ].filter(Boolean).join(' · ');
}

function Mini({ value, label }) {
  return (
    <div className="ps-mini">
      <div className="ps-mini__v">{value}</div>
      <div className="ps-mini__l">{label}</div>
    </div>
  );
}

/** Gol fatti e subiti per fascia di minuti: due barre per fascia, con i numeri. */
function Bands({ bands, halves }) {
  const f = bands?.for || [], a = bands?.against || [];
  const max = Math.max(1, ...f.filter(has), ...a.filter(has));
  const peak = (arr) => (arr.length ? arr.indexOf(Math.max(...arr.filter(has))) : -1);
  const pf = peak(f), pa = peak(a);
  const bar = (v, cls) => (
    <span className="tc-band__track"><span className={cls} style={{ width: `${((v || 0) / max) * 100}%` }} /></span>
  );
  return (
    <div>
      <h3 className="ps-subh">Quando segnano e quando subiscono</h3>
      {bands && (
        <div className="tc-bands" role="table" aria-label="Gol fatti e subiti per fascia di minuti">
          <div className="tc-band tc-band--head" role="row">
            <span role="columnheader">Minuti</span>
            <span role="columnheader"><i className="tc-key tc-key--for" aria-hidden="true" />Fatti</span>
            <span role="columnheader"><i className="tc-key tc-key--against" aria-hidden="true" />Subiti</span>
          </div>
          {BAND_LABELS.map((label, i) => (
            <div key={label} className="tc-band" role="row">
              <span role="rowheader">{label}</span>
              <span role="cell" className={i === pf ? 'tc-band__peak' : ''}>{bar(f[i], 'tc-band__for')}<b>{f[i] ?? '—'}</b></span>
              <span role="cell" className={i === pa ? 'tc-band__peak tc-band__peak--against' : ''}>{bar(a[i], 'tc-band__against')}<b>{a[i] ?? '—'}</b></span>
            </div>
          ))}
        </div>
      )}
      {halves && (
        <p className="ps-note" style={{ marginTop: 6 }}>
          1° tempo: {halves.for?.[0] ?? '?'} fatti, {halves.against?.[0] ?? '?'} subiti · 2° tempo: {halves.for?.[1] ?? '?'} fatti, {halves.against?.[1] ?? '?'} subiti.
          {' '}Contano i gol con il minuto registrato.
        </p>
      )}
    </div>
  );
}

const ROLE = { POR: 'P', DIF: 'D', CEN: 'C', ATT: 'A' };

/**
 * I numeri della pagina «Stats» di Tuttocampo salvati nella scheda (`tcStats`)
 * e i giocatori con presenze, minuti, gol, assist e MVP. Dati inseriti dagli
 * utenti di Tuttocampo: si mostrano con la data e con i limiti dichiarati.
 */
export default function TcStatsCard({ scout }) {
  const s = scout.tcStats;
  if (!s) return null;
  const st = scout.standing || {};
  const players = keyPlayers(scout.players || []).slice(0, 12);
  const minis = [
    has(s.avgGoals) && [fmt(s.avgGoals), 'gol segnati a partita'],
    has(s.unbeaten) && [s.unbeaten, 'partite di fila senza perdere (record)'],
    (has(s.streakW) || has(s.streakD) || has(s.streakL)) && [`${s.streakW ?? '–'}·${s.streakD ?? '–'}·${s.streakL ?? '–'}`, 'serie più lunghe V·N·P'],
    (has(s.penFor) || has(s.penAgainst)) && [`${s.penFor ?? '–'}·${s.penAgainst ?? '–'}`, 'rigori a favore·contro'],
    has(s.avgAge) && [fmt(s.avgAge), 'età media'],
    has(s.playersUsed) && [s.playersUsed, 'giocatori schierati'],
    // Zero cartellini dopo diverse gare vuol dire dati non inseriti: meglio non mostrarli.
    (s.yellow > 0 || s.red > 0) && [`${s.yellow ?? 0}·${s.red ?? 0}`, 'ammonizioni·espulsioni']
  ].filter(Boolean);
  const homeAway = [s.ptsHome, s.ptsAway, s.gfHome, s.gfAway, s.gsHome, s.gsAway].some(has);
  const partial = Object.entries(s.rankings || {}).filter(([, r]) => r.total > r.shown);

  return (
    <Card title="📊 Numeri da Tuttocampo">
      <div className="stack" style={{ gap: 14 }}>
        {s.highlights?.length > 0 && (
          <ul className="tc-highlights">
            {s.highlights.map((h) => <li key={h}>{h}</li>)}
          </ul>
        )}

        {minis.length > 0 && (
          <div className="ps-minis">{minis.map(([v, l]) => <Mini key={l} value={v} label={l} />)}</div>
        )}

        {homeAway && (
          <div>
            <h3 className="ps-subh">Casa e trasferta</h3>
            <table className="tc-table">
              <thead><tr><th /><th>Punti</th><th>Gol fatti</th><th>Gol subiti</th></tr></thead>
              <tbody>
                <tr><th>Casa</th><td>{s.ptsHome ?? '—'}</td><td>{s.gfHome ?? '—'}</td><td>{s.gsHome ?? '—'}</td></tr>
                <tr><th>Trasferta</th><td>{s.ptsAway ?? '—'}</td><td>{s.gfAway ?? '—'}</td><td>{s.gsAway ?? '—'}</td></tr>
              </tbody>
            </table>
          </div>
        )}

        {(s.bands || s.halves) && <Bands bands={s.bands} halves={s.halves} />}

        {players.length > 0 && (
          <div>
            <h3 className="ps-subh">Giocatori chiave</h3>
            {/* Una riga per giocatore, i numeri che ci sono: niente colonne da scorrere sul telefono. */}
            <div className="tc-plist">
              {players.map((p) => (
                <div key={p.id || p.name} className="tc-prow">
                  <span className="tc-prow__name">{p.name}{p.role ? <small> {ROLE[p.role] || p.role}</small> : null}</span>
                  <span className="tc-prow__nums">
                    {[
                      p.apps != null && `${p.apps} pres.${p.starts != null && p.starts !== p.apps ? ` (${p.starts} tit.)` : ''}`,
                      p.minutes != null && `${p.minutes}′`,
                      p.goals ? `${p.goals} gol` : null,
                      p.assists ? `${p.assists} assist` : null,
                      p.mvp ? `MVP ×${p.mvp}` : null
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
              ))}
            </div>
            <p className="ps-note" style={{ marginTop: 6 }}>
              {st.g ? `Su ${st.g} partite. ` : ''}P portiere, D difensore, C centrocampista, A attaccante.
              {partial.length > 0 && ' Tuttocampo mostra i primi 5 di ogni classifica: per averli tutti tocca «Mostra tutti» su ognuna prima di copiare.'}
            </p>
          </div>
        )}

        <p className="ps-note">
          Da Tuttocampo{s.asOf ? `, numeri del ${s.asOf}` : ''}{s.chartsAsOf ? `, grafici del ${s.chartsAsOf}` : ''}. Dati inseriti dagli utenti del sito: possono essere incompleti (formazioni, marcatori, minuti).
        </p>
      </div>
    </Card>
  );
}
