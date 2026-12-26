import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useCollection, useClub, where, orderBy, limit } from '../../lib/db';
import { playerInsight } from '../../lib/insights';
import { suspendedIn, compBucket } from '../../lib/discipline';
import { Card, Kpi, Badge, Empty, Loading, Alert, Bars, Button } from '../components/ui';
import { Link } from 'react-router-dom';
import { fmtShort, fmtDate, toDate, sortPlayers, seasonStart, shortName } from '../../lib/format';
import { can } from '../lib/permissions';
import { ensureAttendanceSummaries, useReasons, withReasons } from '../../lib/trainings';
import { useMedical, withMedical } from '../../lib/medical';
import { goalsByCause, setPieceBalance } from '../../lib/goalCauses';
import LeagueTrend from '../components/LeagueTrend';
import GameSituations from '../components/GameSituations';
import PlayerImpact from '../components/PlayerImpact';
import Availability from '../components/Availability';

const isoWeek = (d) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const start = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-${String(Math.ceil(((t - start) / 86400000 + 1) / 7)).padStart(2, '0')}`;
};

// «Campionato» per prima: in 30 secondi come stiamo andando rispetto al girone.
const TABS = [['campionato', 'Campionato'], ['rendimento', 'Rendimento'], ['partite', 'Partite'], ['giocatori', 'Giocatori'], ['disponibilita', 'Disponibilità'], ['rotazione', 'Rotazione'], ['impiego', 'Impiego'], ['allenamenti', 'Allenamenti'], ['gol', 'Gol'], ['disciplina', 'Disciplina'], ['note', 'Note']];

export default function Analisi() {
  const { user } = useAuth();
  const { club } = useClub();
  const staff = can(user?.role, 'attendance.write') || can(user?.role, 'matchstats.write');
  const [tab, setTab] = useState('campionato');

  const { data: players, loading } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  const { data: matchesAll } = useCollection('events', useMemo(() => [where('seasonId', '==', club.season), where('type', '==', 'match')], [club.season]));
  const { data: seasonEvents } = useCollection('events', useMemo(() => [where('date', '>=', seasonStart(club.season)), orderBy('date', 'desc'), limit(500)], [club.season]), staff);
  const trainingsAll = useMemo(() => seasonEvents.filter((e) => e.type === 'training'), [seasonEvents]);
  // Solo la stagione: senza filtro gol e note si mescolavano con quelli delle stagioni passate.
  const { data: matchStats } = useCollection('matchStats', useMemo(() => [where('date', '>=', seasonStart(club.season))], [club.season]), staff);
  // Le presenze arrivano dal riepilogo salvato su ogni seduta, non da tutte le righe di /attendance.
  useEffect(() => {
    if (!can(user?.role, 'attendance.write') || !trainingsAll.length) return;
    ensureAttendanceSummaries(trainingsAll).catch((e) => console.warn('riepilogo presenze', e));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainingsAll.length > 0]);

  const season = club.season;
  const matches = useMemo(() => matchesAll.filter((m) => !m.seasonId || m.seasonId === season), [matchesAll, season]);
  const trainings = useMemo(() => trainingsAll.filter((m) => !m.seasonId || m.seasonId === season), [trainingsAll, season]);
  const played = useMemo(() => matches.filter((m) => m.scoreHome != null).sort((a, b) => toDate(a.date) - toDate(b.date)), [matches]);
  // Bilancio, punti e analisi dei gol: solo gare ufficiali, come in classifica e nel report.
  const official = useMemo(() => played.filter((m) => compBucket(m.competition) !== 'amichevole'), [played]);
  const competitionOf = useMemo(() => Object.fromEntries(matches.map((m) => [m.id, m.competition || ''])), [matches]);
  const officialStats = useMemo(() => matchStats.filter((m) => compBucket(m.competition || competitionOf[m.eventId] || '') !== 'amichevole'), [matchStats, competitionOf]);

  // Motivi delle assenze e storico degli infortuni: riservati, si leggono solo per la scheda che li usa.
  const since = useMemo(() => seasonStart(season), [season]);
  const reasons = useReasons(since, staff && tab === 'disponibilita');
  const medical = useMedical(players, can(user?.role, 'medical.read') && tab === 'disponibilita');

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div><h1>Andamento squadra</h1><p>Stagione {season} · {official.length === 1 ? '1 gara ufficiale' : `${official.length} gare ufficiali`} con risultato</p></div>
        {staff && <Button as={Link} to="/report" size="sm" variant="secondary">📄 Report per la squadra</Button>}
      </div>
      <div className="chiprow">
        {TABS.filter(([k]) => staff || ['campionato', 'rendimento', 'rotazione', 'disciplina'].includes(k)).filter(([k]) => k !== 'impiego' || staff).map(([k, l]) => (
          <button key={k} className={`chip ${tab === k ? 'chip--on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'campionato' && <LeagueTrend club={club} matches={matches} user={user} canFix={can(user?.role, 'events.write')} />}
      {tab === 'partite' && <GameSituations matches={matches} sheets={officialStats} />}
      {tab === 'giocatori' && <PlayerImpact matches={matches} sheets={officialStats} players={players} />}
      {tab === 'disponibilita' && <Availability matches={matches} trainings={withReasons(trainings, reasons)} sheets={officialStats} players={withMedical(players, medical)} club={club} />}
      {tab === 'rendimento' && <Rendimento played={official} friendlies={played.length - official.length} club={club} />}
      {tab === 'rotazione' && <Rotazione players={players} matchStats={officialStats} />}
      {tab === 'impiego' && <Impiego players={players} club={club} />}
      {tab === 'allenamenti' && <Allenamenti players={players} trainings={trainings} />}
      {tab === 'gol' && <Gol matchStats={officialStats} matches={matches} />}
      {tab === 'disciplina' && <Disciplina players={players} club={club} />}
      {tab === 'note' && <Note matchStats={matchStats} matches={matches} />}
    </>
  );
}

/* ------------------------------- rendimento ------------------------------- */

function Rendimento({ played, friendlies = 0, club }) {
  const rows = played.map((m) => {
    const us = Number(m.home === false ? m.scoreAway : m.scoreHome);
    const them = Number(m.home === false ? m.scoreHome : m.scoreAway);
    const pts = us > them ? 3 : us === them ? 1 : 0;
    return { m, us, them, pts, home: m.home !== false };
  });
  if (!rows.length) return <Card><Empty title="Nessun risultato registrato">Inserisci i risultati dalla sezione Partite per vedere il rendimento.</Empty></Card>;

  const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
  const pts = sum(rows, (r) => r.pts);
  const home = rows.filter((r) => r.home), away = rows.filter((r) => !r.home);
  const last5 = rows.slice(-5);
  const half = Math.floor(rows.length / 2);
  const first = rows.slice(0, half), second = rows.slice(half);
  const ppg = (l) => (l.length ? (sum(l, (r) => r.pts) / l.length).toFixed(2) : '—');

  return (
    <>
      <div className="grid grid--kpi">
        <Kpi value={pts} label={`Punti in ${rows.length} gare`} accent />
        <Kpi value={ppg(rows)} label="Punti a partita" />
        <Kpi value={sum(rows, (r) => r.us)} label="Gol fatti" />
        <Kpi value={sum(rows, (r) => r.them)} label="Gol subiti" tone="red" />
      </div>

      <Card title="Ultime cinque">
        <div className="btnrow">
          {last5.map((r) => (
            <Badge key={r.m.id} tone={r.pts === 3 ? 'green' : r.pts === 1 ? 'orange' : 'red'}>
              {r.pts === 3 ? 'V' : r.pts === 1 ? 'N' : 'P'} {r.us}-{r.them} {r.m.opponent}
            </Badge>
          ))}
        </div>
      </Card>

      <Card title="Casa e trasferta">
        <Bars rows={[
          { label: `Casa (${home.length})`, value: Number(ppg(home)) || 0 },
          { label: `Trasferta (${away.length})`, value: Number(ppg(away)) || 0 }
        ]} max={3} unit=" pt/g" />
      </Card>

      {rows.length >= 4 && (
        <Card title="Prima e seconda metà">
          <Bars rows={[
            { label: `Prime ${first.length}`, value: Number(ppg(first)) || 0 },
            { label: `Ultime ${second.length}`, value: Number(ppg(second)) || 0 }
          ]} max={3} unit=" pt/g" />
          <p><small>Se la seconda barra è più lunga, la squadra sta crescendo.</small></p>
        </Card>
      )}

      <Card title="Gare ufficiali">
        <div className="tablewrap">
          <table className="data">
            <thead><tr><th>Data</th><th>Avversario</th><th>Ris.</th><th>Pt</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.m.id}><td>{fmtShort(r.m.date)}</td><td>{r.m.opponent}{r.home ? '' : ' (T)'}</td><td>{r.us}-{r.them}</td><td>{r.pts}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
              {friendlies > 0 && <p><small>Amichevoli escluse da bilancio e punti: {friendlies}.</small></p>}
      </Card>
    </>
  );
}

/* -------------------------------- rotazione -------------------------------- */

function Rotazione({ players, matchStats = [] }) {
  // Minuti disponibili: la durata vera delle gare ufficiali chiuse (90, 95…);
  // senza schede caricate, 90 per ogni gara ufficiale.
  const sheets = matchStats.filter((m) => m.closed);
  const total = Math.max(1, sheets.length || Math.max(0, ...players.map((p) => p.stats?.officialMatches ?? p.stats?.matchesPlayedTotal ?? 0)));
  const possible = sheets.length ? sheets.reduce((a, m) => a + (Number(m.duration) || 90), 0) : total * 90;
  const rows = sortPlayers(players).map((p) => ({ p, minutes: p.stats?.minutes || 0, pct: Math.round(((p.stats?.minutes || 0) / possible) * 100) }))
    .sort((a, b) => b.minutes - a.minutes);
  if (!rows.some((r) => r.minutes)) return <Card><Empty title="Nessun minutaggio">Chiudi le schede gara per popolare la rotazione.</Empty></Card>;

  const heavy = rows.filter((r) => r.pct >= 70).length;
  const light = rows.filter((r) => r.pct < 10).length;
  return (
    <>
      <div className="grid grid--kpi">
        <Kpi value={heavy} label="Oltre il 70% dei minuti" accent />
        <Kpi value={rows.filter((r) => r.pct >= 30 && r.pct < 70).length} label="Fra 30% e 70%" />
        <Kpi value={light} label="Sotto il 10%" tone={light > 5 ? 'orange' : undefined} />
        <Kpi value={total} label="Gare chiuse" />
      </div>
      <Card title="Minuti giocati su quelli disponibili">
        <Bars rows={rows.map((r) => ({ key: r.p.id, label: shortName(r.p.fullName), value: r.pct, color: r.pct >= 70 ? 'var(--red)' : r.pct < 10 ? 'var(--orange)' : 'var(--ink-soft)' }))} max={100} unit="%" labelWidth={124} />
        <p><small>Rosso: chi gioca quasi sempre. Arancione: chi quasi mai. È il quadro da avere in mente prima dei colloqui.</small></p>
      </Card>
    </>
  );
}

/* ----------------------------- allenamenti ----------------------------- */

function Allenamenti({ players, trainings }) {
  const past = trainings.filter((t) => !t.cancelled && toDate(t.date) < new Date());
  const byWeek = {};
  past.forEach((t) => {
    const sum = t.attendanceSummary;
    if (!sum?.total) return;
    const k = isoWeek(toDate(t.date));
    const w = (byWeek[k] ||= { sessions: 0, present: 0, total: 0 });
    w.sessions += 1; w.present += sum.present; w.total += sum.total;
  });
  const weeks = Object.entries(byWeek).sort(([a], [b]) => a.localeCompare(b)).slice(-12);

  const cross = sortPlayers(players).map((p) => {
    const i = playerInsight(p);
    return { p, att: i.attendancePct ?? 0, minutes: p.stats?.minutes || 0 };
  }).filter((r) => r.att || r.minutes).sort((a, b) => b.att - a.att);

  if (!weeks.length) return <Card><Empty title="Nessuna presenza registrata">Le presenze si registrano da Allenamenti.</Empty></Card>;
  return (
    <>
      <Card title="Presenza media per settimana">
        <Bars rows={weeks.map(([k, w]) => ({ label: `Sett. ${k.split('-')[1]}`, value: Math.round((w.present / w.total) * 100) }))} max={100} unit="%" />
        <p><small>Un calo di due settimane di fila, prima delle scuse, è un segnale.</small></p>
      </Card>
      <Card title="Chi si allena e chi gioca">
        <div className="tablewrap">
          <table className="data">
            <thead><tr><th>Giocatore</th><th>Allen.</th><th>Minuti</th><th></th></tr></thead>
            <tbody>
              {cross.map((r) => (
                <tr key={r.p.id}>
                  <td>{r.p.fullName}</td><td>{r.att}%</td><td>{r.minutes}</td>
                  <td>{r.att >= 75 && r.minutes < 90 ? <Badge tone="orange">si allena, non gioca</Badge> : r.att < 50 && r.minutes > 270 ? <Badge tone="purple">gioca, si allena poco</Badge> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p><small>Le due etichette segnalano le situazioni che di solito generano discussioni nello spogliatoio.</small></p>
      </Card>
    </>
  );
}

/* ---------------------------------- gol ---------------------------------- */

function Gol({ matchStats }) {
  const closed = matchStats.filter((m) => m.closed);
  const bands = ['1-15', '16-30', '31-45', '46-60', '61-75', '76-90+'];
  const scored = bands.map(() => 0), conceded = bands.map(() => 0);
  // Gol senza minuto (es. letti dal referto): contati a parte, non spariscono.
  const untimed = { scored: 0, conceded: 0 };
  closed.forEach((m) => (m.events || []).forEach((e) => {
    if (e.type !== 'gol' && e.type !== 'gol_subito') return;
    const mine = e.type === 'gol';
    if (e.minute == null || e.minute === '' || Number.isNaN(Number(e.minute))) { untimed[mine ? 'scored' : 'conceded'] += 1; return; }
    const idx = Math.min(5, Math.max(0, Math.floor((Number(e.minute) - 1) / 15)));
    (mine ? scored : conceded)[idx] += 1;
  }));
  if (!closed.length) return <Card><Empty title="Nessuna gara chiusa">Chiudi le schede gara per vedere quando segniamo e subiamo.</Empty></Card>;
  const max = Math.max(1, ...scored, ...conceded);
  return (
    <>
      <Card title="Gol fatti per fascia di minuti">
        <Bars rows={bands.map((b, i) => ({ label: b, value: scored[i] }))} max={max} tone="var(--green)" />
      </Card>
      <Card title="Gol subiti per fascia di minuti">
        <Bars rows={bands.map((b, i) => ({ label: b, value: conceded[i] }))} max={max} tone="var(--red)" />
        <p><small>Registrali dalla scheda gara con «Gol subito». Se una fascia domina, è lì che si lavora in settimana.{untimed.scored + untimed.conceded > 0 ? ` Senza minuto: ${untimed.scored} fatti, ${untimed.conceded} subiti.` : ''} Solo gare ufficiali.</small></p>
      </Card>
      <GoalCauses sheets={closed} type="gol" />
      <GoalCauses sheets={closed} type="gol_subito" />
      <SetPieces sheets={closed} />
    </>
  );
}

/** Come nascono i gol subiti: dalla causa scelta nella scheda gara. */
/** Come nascono i gol fatti («gol») o subiti («gol_subito»), dalla causa scelta nella scheda gara. */
function GoalCauses({ sheets, type }) {
  const mine = type === 'gol';
  const c = goalsByCause(sheets, type);
  if (!c.total) return null;
  return (
    <Card title={mine ? 'Come nascono i nostri gol' : 'Come nascono i gol subiti'}>
      {c.known === 0 ? (
        <p style={{ margin: 0 }}><small>Nessun gol {mine ? 'fatto' : 'subito'} con la causa: indicala nella scheda gara, accanto a ogni «{mine ? 'Gol' : 'Gol subito'}».</small></p>
      ) : (
        <>
          <Bars rows={c.causes.map((x) => ({ label: x.label, value: x.n }))} tone={mine ? 'var(--green)' : 'var(--red)'} labelWidth={170} />
          <p><small>
            {c.groups.map((g) => `${g.label} ${g.n} (${Math.round((g.n / c.known) * 100)}%)`).join(' · ')}
            {c.missing > 0 ? ` · senza causa: ${c.missing} su ${c.total}` : ''}
          </small></p>
        </>
      )}
    </Card>
  );
}

/** Palle inattive (angoli, punizioni, rimesse, rigori): quanti gol fatti e subiti. */
function SetPieces({ sheets }) {
  const b = setPieceBalance(sheets);
  if (!b.scored && !b.conceded) return null;
  const net = b.scored - b.conceded;
  return (
    <Card title="Palle inattive">
      <div className="grid grid--kpi">
        <Kpi value={b.scored} label="gol fatti da palla inattiva" />
        <Kpi value={b.conceded} label="gol subiti da palla inattiva" tone={b.conceded > b.scored ? 'red' : undefined} />
      </div>
      <p style={{ margin: '8px 0 0' }}><small>
        Bilancio {net > 0 ? `+${net}` : net}: {net > 0 ? 'le palle inattive ci fanno guadagnare' : net < 0 ? 'sulle palle inattive perdiamo più di quanto guadagniamo' : 'in pari'}. Contano solo i gol con la causa indicata nella scheda gara.
      </small></p>
    </Card>
  );
}

/* ------------------------------- disciplina ------------------------------- */

function Disciplina({ players, club }) {
  const rows = sortPlayers(players).map((p) => ({ p, i: playerInsight(p, club) }))
    .filter((r) => r.i.yellow || r.i.red || r.i.cup.yellow || r.i.cup.red || suspendedIn(r.p).length || r.i.autoSuspendedIn.length).sort((a, b) => (b.i.yellow + b.i.cup.yellow) - (a.i.yellow + a.i.cup.yellow));
  const where = (list) => list.map((k) => (k === 'coppa' ? 'coppa' : 'campionato')).join(' e ');
  if (!rows.length) return <Card><Empty title="Nessun cartellino" /></Card>;
  return (
    <Card title="Ammonizioni in campionato">
      <Bars rows={rows.map((r) => ({ key: r.p.id, label: shortName(r.p.fullName), value: r.i.yellow, color: r.i.diffidaIn.includes('campionato') ? 'var(--orange)' : 'var(--ink-soft)' }))} labelWidth={124} />
      <small style={{ display: 'block', marginTop: 6, color: 'var(--muted)' }}>
        Coppa Lombardia a parte (non fa cumulo): {rows.filter((r) => r.i.cup.yellow || r.i.cup.red).map((r) => `${shortName(r.p.fullName)} ${r.i.cup.yellow}🟨${r.i.cup.red ? ` ${r.i.cup.red}🟥` : ''}`).join(' · ') || 'nessun cartellino'}.
      </small>
      <div className="btnrow" style={{ marginTop: 10 }}>
        {rows.filter((r) => r.i.diffidaIn.length).map((r) => <Badge key={`d${r.p.id}`} tone="orange">{r.p.fullName} in diffida ({where(r.i.diffidaIn)})</Badge>)}
        {rows.filter((r) => suspendedIn(r.p).length || r.i.autoSuspendedIn.length).map((r) => <Badge key={`s${r.p.id}`} tone="purple">{r.p.fullName} squalificato ({where([...new Set([...suspendedIn(r.p), ...r.i.autoSuspendedIn])])})</Badge>)}
      </div>
    </Card>
  );
}

/* ---------------------------------- note ---------------------------------- */

function Note({ matchStats, matches }) {
  const byId = Object.fromEntries(matches.map((m) => [m.id, m]));
  const { data: notes, loading } = useCollection('matchFiles', useMemo(() => [where('slot', '==', 'nota')], []));
  // Le gare salvate prima dello spostamento hanno ancora la nota sulla scheda.
  const text = Object.fromEntries([...matchStats.filter((m) => m.postNote).map((m) => [m.eventId || m.id, m.postNote]), ...notes.filter((n) => n.text != null).map((n) => [n.eventId, n.text])]);
  const rows = matchStats.map((m) => ({ m: { ...m, postNote: text[m.eventId || m.id] }, match: byId[m.eventId || m.id] })).filter(({ m }) => m.postNote)
    .sort((a, b) => (toDate(b.m.date)?.getTime() || 0) - (toDate(a.m.date)?.getTime() || 0));
  if (loading) return <Loading />;
  if (!rows.length) return <Card><Empty title="Nessuna nota">Dopo ogni gara, tre righe nella scheda: qui le rileggi in fila.</Empty></Card>;
  return (
    <div className="stack">
      {rows.map(({ m, match }) => (
        <Card key={m.id} title={`${match?.opponent || m.opponent || '—'} · ${fmtDate(m.date)}`}
          action={match?.scoreHome != null ? <Badge tone="grey">{match.home === false ? `${match.scoreAway}-${match.scoreHome}` : `${match.scoreHome}-${match.scoreAway}`}</Badge> : null}>
          <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{m.postNote}</p>
        </Card>
      ))}
    </div>
  );
}


/* --------------------------------- impiego --------------------------------- */

/**
 * Chi non gioca da tempo e perché: infortunio, squalifica o scelta tecnica.
 * Serve al mister per preparare i colloqui, non per giustificarsi.
 */
function Impiego({ players, club }) {
  const rows = sortPlayers(players).map((p) => {
    const i = playerInsight(p, club);
    // Settimane senza giocare contate sulle gare (idleWeeks): una sosta non è una scelta tecnica.
    const reason = p.injury?.active ? ['Infortunio', 'blue'] : suspendedIn(p).length || i.autoSuspendedIn.length ? ['Squalifica', 'purple']
      : i.neverPlayed ? ['Mai impiegato', 'red'] : i.idleWeeks >= 3 ? ['Scelta tecnica', 'orange'] : null;
    return { p, i, reason };
  }).filter((r) => r.reason).sort((a, b) => (b.i.weeksSincePlayed ?? 99) - (a.i.weeksSincePlayed ?? 99));

  if (!rows.length) return <Card><Empty title="Nessuno fermo">Nessun infortunato né squalificato, e tutti hanno visto il campo nelle ultime tre settimane di gare.</Empty></Card>;
  return (
    <Card title="Infortunati, squalificati e fermi da tre settimane">
      <div className="plist">
        {rows.map(({ p, i, reason }) => (
          <div key={p.id} className="prow">
            <span className="prow__num">{p.position}</span>
            <span className="prow__body">
              <span className="prow__name">{p.fullName}</span>
              <span className="prow__meta">
                <span>{i.lastPlayed ? `ultima gara ${fmtDate(i.lastPlayed)}` : 'nessuna presenza'}</span>
                <span>{i.attended}/{i.totalTrainings} allen.</span>
                {p.injury?.expectedReturn && <span>rientro {fmtDate(p.injury.expectedReturn)}</span>}
              </span>
            </span>
            <Badge tone={reason[1]}>{reason[0]}</Badge>
          </div>
        ))}
      </div>
      <p><small>«Scelta tecnica» è ciò che resta quando non c'è né infortunio né squalifica: la parte che va spiegata di persona.</small></p>
    </Card>
  );
}
