import { useMemo, useState } from 'react';
import { useGirone } from '../lib/crl';
import { leagueDashboard, teamLabel } from '../lib/trend';

const quante = (n, uno, piu) => `${n} ${n === 1 ? uno : piu}`;

/**
 * Il campionato della squadra a colpo d'occhio: punti e posizione, i gol giornata
 * per giornata (si tocca una colonna per il risultato), casa e trasferta. Dai
 * comunicati CRL, come in Andamento. Senza dati di questa stagione non si mostra.
 */
export default function Cammino({ club }) {
  const { data: girone } = useGirone();
  const d = useMemo(() => {
    if (!girone || (girone.season && club.season && girone.season !== club.season)) return null;
    const x = leagueDashboard(girone, club.clubName);
    return x && !x.empty ? x : null;
  }, [girone, club.season, club.clubName]);
  const [scelta, setScelta] = useState(null);
  if (!d) return null;

  const { me, games: gare } = d;
  const somma = (l, f) => l.reduce((a, g) => a + f(g), 0);
  const vista = gare[scelta ?? gare.length - 1] || gare[gare.length - 1];
  const alto = Math.max(1, ...gare.map((g) => g.gf));
  const basso = Math.max(1, ...gare.map((g) => g.ga));
  const px = Math.min(22, 170 / (alto + basso));
  const parti = [['In trasferta', gare.filter((g) => !g.home), 'var(--red)'], ['In casa', gare.filter((g) => g.home), 'var(--ink)']].filter(([, l]) => l.length);

  return (
    <>
      <section className="vetta" aria-label="La nostra classifica">
        <svg aria-hidden="true" width="130" height="150" viewBox="0 0 130 150" fill="#fff"><path d="M26 0h26v75H26zM78 0h26v75H78zM0 75h26v75H0zM52 75h26v75H52zM104 75h26v75h-26z" /></svg>
        <p className="vetta__punti"><b>{me.pts}</b><span>punti,<br />{me.pos}° posto</span></p>
        <p>{quante(me.v, 'vinta', 'vinte')}, {me.n} pari, {quante(me.p, 'persa', 'perse')}</p>
      </section>

      <section className="card gol" aria-label="I gol giornata per giornata">
        <h2>{somma(gare, (g) => g.gf)} gol fatti, {somma(gare, (g) => g.ga)} subiti</h2>
        <p className="gol__chiave"><i className="gol__k" />Fatti<i className="gol__k gol__k--s" />Subiti<span>Tocca una giornata</span></p>
        <div className="gol__colonne" style={{ '--n': gare.length, height: (alto + basso) * px + 8 }}>
          {gare.map((g, i) => (
            <button key={g.date} type="button" aria-pressed={g === vista} aria-label={`Giornata ${g.round}, ${teamLabel(g.opp)}, ${g.gf} a ${g.ga}`} onClick={() => setScelta(i)}>
              <i style={{ bottom: basso * px + 5, height: g.gf * px }} />
              <i className="gol__s" style={{ top: alto * px + 5, height: g.ga * px }} />
            </button>
          ))}
        </div>
        <div className="gol__vista" aria-live="polite">
          <p><small>Giornata {vista.round}, {vista.home ? 'in casa' : 'in trasferta'}</small><b>{teamLabel(vista.opp)}</b></p>
          <p>{{ 3: 'Vinta', 1: 'Pareggiata', 0: 'Persa' }[vista.pts]}<b>{vista.gf}-{vista.ga}</b></p>
        </div>
      </section>

      <section className="card dove" aria-label="Casa e trasferta">
        {parti.map(([nome, l, colore]) => {
          const p = somma(l, (g) => g.pts);
          return (
            <div key={nome}>
              <p><b>{nome}</b><span><b>{p} punti</b> in {quante(l.length, 'gara', 'gare')}</span></p>
              <div className="dove__barra"><i style={{ width: `${(p / (l.length * 3)) * 100}%`, background: colore }} /></div>
            </div>
          );
        })}
        <small>Barra piena: tutte vinte.</small>
      </section>
    </>
  );
}
