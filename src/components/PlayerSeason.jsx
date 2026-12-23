import { useMemo, useState } from 'react';
import { Card, Badge, Empty } from './ui';
import { fmtShort, capitalize } from '../lib/format';
import { matchSummary, trainingSummary, TRAINING_STATUS } from '../lib/playerLog';
import { Cartellino } from './Icon';

const WD = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const LONG_WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const COMP = { campionato: 'Campionato', coppa: 'Coppa', amichevole: 'Amichevole' };

/** Una seduta: giorno e, se mancava, la lettera del motivo (il colore da solo non basta). */
export function SessionTile({ row, small = false }) {
  const st = TRAINING_STATUS[row.status] || TRAINING_STATUS.assente;
  const d = row.date;
  const text = `${capitalize(LONG_WD[d.getDay()])} ${d.getDate()} ${MONTHS[d.getMonth()]}: ${st.label.toLowerCase()}`;
  return (
    <span className={`ps-tile ps-tile--${row.status}${small ? ' ps-tile--sm' : ''}`} title={text} aria-label={text} role="img">
      {small ? (
        // Piccola (la striscia in home): giorno e stato, senza segno in alto che coprirebbe il testo.
        <>
          <span className="ps-tile__day">{d.getDate()}</span>
          <span className="ps-tile__st" aria-hidden="true">{row.status === 'presente' ? '✓' : st.short}</span>
        </>
      ) : (
        <>
          <span className="ps-tile__wd">{WD[d.getDay()]}</span>
          <span className="ps-tile__day">{d.getDate()}</span>
          {row.status !== 'presente' && <span className="ps-tile__mark" aria-hidden="true">{st.short}</span>}
        </>
      )}
    </span>
  );
}

/** Legenda degli stati, con il numero di sedute di ognuno. */
function StatusBar({ by, total }) {
  const keys = Object.keys(TRAINING_STATUS).filter((k) => by[k] > 0);
  return (
    <div>
      <div className="ps-sbar" aria-hidden="true">
        {keys.map((k) => <span key={k} className={`ps-sbar__seg ps-sbar__seg--${k}`} style={{ flexGrow: by[k] }} />)}
      </div>
      <div className="ps-sbar__legend">
        {Object.entries(TRAINING_STATUS).map(([k, s]) => (
          <span key={k} className={by[k] ? '' : 'ps-sbar__off'}>
            <i className={`ps-sbar__dot ps-sbar__seg--${k}`} aria-hidden="true" />{s.label} <strong>{by[k]}</strong>
            {total > 0 && by[k] > 0 && <small> · {Math.round((by[k] / total) * 100)}%</small>}
          </span>
        ))}
      </div>
    </div>
  );
}

function Mini({ value, label, sub }) {
  return (
    <div className="ps-mini">
      <div className="ps-mini__v">{value}</div>
      <div className="ps-mini__l">{label}</div>
      {sub && <div className="ps-mini__s">{sub}</div>}
    </div>
  );
}

/* --------------------------------- allenamenti --------------------------------- */

function Allenamenti({ log, teamPct }) {
  const s = useMemo(() => trainingSummary(log), [log]);
  // Sedute raggruppate per mese, dal mese più recente; nel mese in ordine di data.
  const months = useMemo(() => {
    const out = new Map();
    log.forEach((r) => {
      const k = `${r.date.getFullYear()}-${r.date.getMonth()}`;
      if (!out.has(k)) out.set(k, { k, label: `${capitalize(MONTHS[r.date.getMonth()])} ${r.date.getFullYear()}`, rows: [] });
      out.get(k).rows.unshift(r);
    });
    return [...out.values()];
  }, [log]);

  if (!log.length) return <Empty title="Nessuna seduta registrata">Le presenze compaiono qui dopo che il mister le ha segnate.</Empty>;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="ps-hero">
        <div className="ps-hero__v">{s.pct}%</div>
        <div className="ps-hero__t">
          <strong>{s.present} presenze su {s.total} sedute</strong>
          <span>{teamPct != null ? `media della squadra ${teamPct}%` : 'presenza agli allenamenti'}</span>
        </div>
      </div>

      <div className="ps-minis">
        <Mini value={`${s.last.present}/${s.last.total}`} label={`ultime ${s.last.total}`} />
        <Mini value={s.streak} label="di fila adesso" />
        <Mini value={s.bestStreak} label="miglior striscia" />
      </div>

      <StatusBar by={s.by} total={s.total} />
      {s.fitPct != null && (
        <p className="ps-note">Senza le sedute saltate per infortunio sei al <strong>{s.fitPct}%</strong>. Nel totale contano comunque come assenze, come per tutti.</p>
      )}

      {s.months.length > 1 && (
        <div>
          <h3 className="ps-subh">Mese per mese</h3>
          <div className="stack" style={{ gap: 6 }}>
            {[...s.months].reverse().map((m) => (
              <div key={m.key} className="ps-mbar">
                <span className="ps-mbar__l">{m.label.slice(0, 3)}{m.year !== new Date().getFullYear() ? ` ${String(m.year).slice(2)}` : ''}</span>
                <span className="ps-mbar__track"><span style={{ width: `${m.pct}%` }} /></span>
                <span className="ps-mbar__v">{m.present}/{m.total} <small>{m.pct}%</small></span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <h3 className="ps-subh">Tutte le sedute</h3>
        {months.map((m) => (
          <div key={m.k} style={{ marginBottom: 10 }}>
            <div className="ps-tilehead">{m.label} <small>{m.rows.filter((r) => r.status === 'presente').length}/{m.rows.length}</small></div>
            <div className="ps-tiles">{m.rows.map((r) => <SessionTile key={r.eventId} row={r} />)}</div>
          </div>
        ))}
        <p className="ps-note">Lettera sulle assenze: A assente · G giustificato · I infortunato. Contano le sedute in cui eri in rosa.</p>
      </div>
    </div>
  );
}

/* ----------------------------------- partite ----------------------------------- */

function roleText(r) {
  const sp = r.span;
  if (r.status === 'titolare') {
    if (!sp || sp.outAt >= sp.duration) return 'Titolare, tutta la partita';
    return `Titolare, uscito al ${sp.outAt}′${sp.outReason && sp.outReason !== 'cambio' ? ` (${sp.outReason})` : ''}`;
  }
  if (r.status === 'subentrato') {
    if (!sp) return 'Subentrato';
    const tail = sp.outAt < sp.duration ? `, uscito al ${sp.outAt}′${sp.outReason && sp.outReason !== 'cambio' ? ` (${sp.outReason})` : ''}` : '';
    return (sp.inAt >= sp.duration ? 'Entrato nel finale' : `Entrato al ${sp.inAt}′`) + tail;
  }
  if (r.status === 'panchina') return 'In panchina, non entrato';
  if (r.status === 'fuori') return r.called ? 'Convocato, non in distinta' : r.hasCallup ? 'Non convocato' : 'Non in distinta';
  return r.called ? 'Convocato · scheda gara non ancora chiusa' : 'Scheda gara non ancora chiusa';
}

/** Gol, assist e cartellini in parole: «2 gol · ammonito». */
function Eventi({ r }) {
  const parole = [r.goals > 0 && `${r.goals} gol`, r.assists > 0 && `${r.assists} assist`].filter(Boolean).join(' · ');
  return (
    <span className="ps-match__ev">
      {parole}
      {r.yellow > 0 && <>{parole && ' · '}<Cartellino /> {r.yellow > 1 ? `${r.yellow} gialli` : 'ammonito'}</>}
      {r.red > 0 && <>{(parole || r.yellow > 0) && ' · '}<Cartellino tone="red" /> espulso</>}
    </span>
  );
}

function MatchRow({ r }) {
  const res = r.result;
  const tone = !res ? 'none' : res.pts === 3 ? 'w' : res.pts === 1 ? 'd' : 'l';
  const sp = r.span;
  const dur = sp?.duration || r.duration || 90;
  const played = r.status === 'titolare' || r.status === 'subentrato';
  return (
    <div className={`ps-match${played ? '' : ' ps-match--off'}`}>
      <div className="ps-match__top">
        <span className={`ps-match__res ps-match__res--${tone}`} aria-label={res ? `${tone === 'w' ? 'Vinta' : tone === 'd' ? 'Pareggiata' : 'Persa'} ${res.us} a ${res.them}` : 'Risultato non registrato'}>
          <b>{tone === 'w' ? 'V' : tone === 'd' ? 'N' : tone === 'l' ? 'P' : '–'}</b>
          {res && <small>{res.us}-{res.them}</small>}
        </span>
        <span className="ps-match__body">
          <span className="ps-match__opp">{r.opponent}</span>
          <span className="ps-match__meta">{capitalize(fmtShort(r.date))} · {r.home ? 'casa' : 'trasferta'} · {COMP[r.bucket]}</span>
        </span>
        <span className="ps-match__min">{r.closed ? `${r.minutes}′` : '—'}</span>
      </div>
      <div className="ps-match__role">
        <span>{roleText(r)}</span>
        <Eventi r={r} />
      </div>
      {played && sp && (
        <div className="ps-match__bar" aria-hidden="true">
          <span style={{ left: `${(sp.inAt / dur) * 100}%`, width: `${Math.max(1.5, ((sp.outAt - sp.inAt) / dur) * 100)}%` }} />
          <i style={{ left: '50%' }} />
        </div>
      )}
    </div>
  );
}

function Partite({ rows, callups }) {
  const friendlies = rows.filter((r) => !r.official);
  const [which, setWhich] = useState('ufficiali');
  const list = which === 'amichevoli' ? friendlies : rows.filter((r) => r.official);
  const s = useMemo(() => matchSummary(list), [list]);

  if (!rows.length) return <Empty title="Nessuna partita ancora">Dopo la prima gara qui trovi minuti, gol e cartellini partita per partita.</Empty>;

  return (
    <div className="stack" style={{ gap: 14 }}>
      {friendlies.length > 0 && (
        <div className="chiprow" style={{ marginBottom: 0 }}>
          <button className={`chip ${which === 'ufficiali' ? 'chip--on' : ''}`} aria-pressed={which === 'ufficiali'} onClick={() => setWhich('ufficiali')}>Campionato e coppa</button>
          <button className={`chip ${which === 'amichevoli' ? 'chip--on' : ''}`} aria-pressed={which === 'amichevoli'} onClick={() => setWhich('amichevoli')}>Amichevoli ({friendlies.length})</button>
        </div>
      )}

      <div className="ps-minis ps-minis--4">
        <Mini value={s.appearances} label="presenze" sub={`su ${s.matches} gare`} />
        <Mini value={`${s.minutes}′`} label="minuti" sub={s.minutesPct != null ? `${s.minutesPct}% del totale` : null} />
        <Mini value={s.starts} label="da titolare" />
        <Mini value={s.subs} label="subentrato" />
      </div>
      <p className="ps-note" style={{ marginTop: -4 }}>
        {[
          s.perApp != null && `media ${s.perApp}′ a presenza`,
          s.goals > 0 && `${s.goals} gol`,
          s.assists > 0 && `${s.assists} assist`,
          s.bench > 0 && `${s.bench} in panchina senza entrare`,
          s.out > 0 && `${s.out} fuori distinta`,
          which === 'ufficiali' && callups > 0 && `convocato ${callups} ${callups === 1 ? 'volta' : 'volte'}`
        ].filter(Boolean).join(' · ') || 'Nessuna presenza ancora.'}
      </p>
      {s.pending > 0 && <p className="ps-note">{s.pending === 1 ? '1 gara aspetta' : `${s.pending} gare aspettano`} la chiusura della scheda: minuti e gol arrivano quando lo staff la chiude.</p>}

      <div className="stack" style={{ gap: 8 }}>
        {list.map((r) => <MatchRow key={r.eventId} r={r} />)}
      </div>
      <p className="ps-note">La barra è il tempo in campo sulla durata della gara; il segno a metà è l'intervallo.</p>
    </div>
  );
}

/**
 * La stagione di un giocatore esplosa: partita per partita (ruolo, minuti,
 * gol, cartellini) e seduta per seduta (presente o motivo dell'assenza).
 * Mostra solo i dati di chi la guarda.
 */
export default function PlayerSeason({ view, onView, matches, trainings, teamPct, callups, loading }) {
  return (
    <Card title="La tua stagione nel dettaglio" action={loading && <Badge tone="grey">carico…</Badge>}>
      <div className="ps-seg" role="tablist" aria-label="Dettaglio della stagione">
        {[['allenamenti', 'Allenamenti'], ['partite', 'Partite']].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} className={`ps-seg__b ${view === k ? 'ps-seg__b--on' : ''}`} onClick={() => onView(k)}>{label}</button>
        ))}
      </div>
      {loading ? null : view === 'partite' ? <Partite rows={matches} callups={callups} /> : <Allenamenti log={trainings} teamPct={teamPct} />}
    </Card>
  );
}
