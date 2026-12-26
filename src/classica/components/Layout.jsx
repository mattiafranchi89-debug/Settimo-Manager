import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useClub } from '../../lib/db';
import { navFor, tabsFor, ROLES, can, sectionOf, sectionTabs, isClassicUx } from '../lib/permissions';
import { Sheet, Button } from './ui';
import ErrorBoundary from './ErrorBoundary';
import { setNotifyUser } from '../../lib/notify';
import { refreshPushSubscription } from '../../lib/push';
import { syncFixtures } from '../../lib/fixtures';
import { syncResults } from '../../lib/results';
import { ensureUpcomingTrainings } from '../../lib/trainings';
import { refreshActiveStats } from '../../lib/stats';
import { newVersionAvailable } from '../../lib/version';
import { useToast } from './ui';
import { fmtShort, fmtTime } from '../../lib/format';

export default function Layout({ theme, toggleTheme }) {
  const { user, logout } = useAuth();
  const { club, loading: clubLoading } = useClub();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  const nav = navFor(user?.role, user);
  const tabs = tabsFor(user?.role);
  const canCallup = can(user?.role, 'callup.draft');
  const classic = isClassicUx(user?.role);
  // Menu classico: ogni voce si evidenzia solo sulla sua pagina, come al 9 ottobre.
  const section = classic ? pathname : sectionOf(pathname);
  const subTabs = sectionTabs(pathname, user?.role);
  // Una voce resta evidenziata anche nelle sue pagine figlie (es. Calendario su /partite).
  const linkClass = (to) => ({ isActive }) => (isActive || (to !== '/' && section === to) ? 'active' : undefined);
  // Le voci a gruppi, nell'ordine in cui compaiono.
  const groups = nav.reduce((acc, i) => {
    const g = i.group || '';
    const last = acc[acc.length - 1];
    if (last && last.name === g) last.items.push(i); else acc.push({ name: g, items: [i] });
    return acc;
  }, []);

  // Chi salva firma le notifiche; l'iscrizione del telefono si riallinea a ogni apertura.
  useEffect(() => { setNotifyUser(user); }, [user]);
  useEffect(() => { if (user?.uid) refreshPushSubscription(); }, [user?.uid]);
  // Lavori di calendario per chi lo gestisce: le sedute delle prossime tre
  // settimane nei giorni fissi e gli orari ufficiali dai programmi gare del CRL.
  // Le sedute aspettano la configurazione della società: con i valori di
  // partenza si creerebbero nei giorni e all'ora sbagliati.
  const toast = useToast();
  const [update, setUpdate] = useState(false);
  const manager = !!user?.uid && can(user.role, 'events.write');
  useEffect(() => {
    if (!manager || clubLoading) return;
    ensureUpcomingTrainings({ club, user }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager, clubLoading]);
  // Risultati ufficiali dai comunicati CRL: i mancanti si completano da soli.
  // Aspetta la stagione della società: con quella di partenza non troverebbe le partite.
  const resultsAt = useRef(0);
  // Ricalcolo delle statistiche ancora da fare dopo un risultato inserito.
  const statsDue = useRef(false);
  useEffect(() => {
    if (!manager || clubLoading) return undefined;
    const run = () => {
      if (Date.now() - resultsAt.current < 5 * 60000) return;
      resultsAt.current = Date.now();
      syncResults(user, club)
        .then((filled) => {
          filled.forEach((f) => toast(f.provisional ? `Risultato provvisorio (Tuttocampo) inserito: ${f.us}-${f.them} con ${f.opponent}`
          : `Risultato ufficiale CRL ${f.corrected ? 'corretto' : 'inserito'}: ${f.us}-${f.them} con ${f.opponent}`));
          // Una gara giocata sconta una giornata di squalifica anche prima di chiuderne la scheda.
          // I risultati non si ripropongono: se il ricalcolo fallisce, si riprova al prossimo giro.
          if (filled.length) statsDue.current = true;
          if (!statsDue.current) return null;
          return refreshActiveStats(club.season).then(() => { statsDue.current = false; });
        })
        .catch((e) => console.warn('risultati CRL', e));
    };
    run();
    const onShow = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager, clubLoading, club.season]);
  useEffect(() => {
    const syncTimes = () => {
      if (!manager) return;
      syncFixtures(user)
        .then((changed) => changed.forEach((c) => toast(`Orario ufficiale CRL: ${c.opponent} ${fmtShort(c.to)} alle ${fmtTime(c.to)}`)))
        .catch((e) => console.warn('orari CRL', e));
    };
    syncTimes();
    // L'app installata resta aperta in memoria per giorni: al ritorno in primo
    // piano si cerca una versione nuova e si riallineano gli orari.
    let last = Date.now();
    const onShow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5 * 60000) return;
      last = Date.now();
      newVersionAvailable().then((v) => v && setUpdate(true)).catch(() => {});
      syncTimes();
    };
    document.addEventListener('visibilitychange', onShow);
    const timer = setInterval(onShow, 30 * 60000);
    return () => { document.removeEventListener('visibilitychange', onShow); clearInterval(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, user?.role]);

  const go = (to) => { setMore(false); navigate(to); };

  return (
    <div className="app">
      <header className="topbar">
        <img className="topbar__logo" src={club.logoUrl} alt="" onError={(e) => { e.currentTarget.src = '/logo.png'; }} />
        <div className="topbar__titles">
          <div className="topbar__club">{club.clubName}</div>
          <div className="topbar__meta">{club.teamName} · Stagione {club.season}</div>
        </div>
        <div className="topbar__actions">
          <button className="iconbtn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}>
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <button className="iconbtn" onClick={() => setMore(true)} aria-label="Menu">☰</button>
        </div>
      </header>

      <div className="shell">
        <nav className="sidebar" aria-label="Navigazione principale">
          {canCallup && (
            <div className="sidebar__cta">
              <Button block onClick={() => navigate('/convocazioni/nuova')}>＋ Nuova convocazione</Button>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.name || 'top'}>
              {g.name && <div className="navgroup">{g.name}</div>}
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={linkClass(i.to)}>
                  <span aria-hidden="true">{i.icon}</span>{i.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <main className="main">
          {update && (
            <div className="updatebar" role="status">
              <span>È disponibile una versione nuova dell'app.</span>
              <Button size="sm" onClick={() => window.location.reload()}>Aggiorna</Button>
            </div>
          )}
          {subTabs.length > 0 && (
            <nav className="subtabs" aria-label="Sezioni">
              {subTabs.map((t) => (
                <NavLink key={t.to} to={t.to} end className={({ isActive }) => `subtab${isActive ? ' subtab--on' : ''}`}>{t.label}</NavLink>
              ))}
            </nav>
          )}
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {classic && canCallup && (
        <button className="fab" onClick={() => navigate('/convocazioni/nuova')}>＋ NUOVA CONVOCAZIONE</button>
      )}

      <nav className="tabbar" aria-label="Navigazione rapida" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, 1fr)` }}>
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/'} className={linkClass(t.to)}>
            <span aria-hidden="true">{t.icon}</span>{t.label}
          </NavLink>
        ))}
        <a href="#menu" onClick={(e) => { e.preventDefault(); setMore(true); }}>
          <span aria-hidden="true">⋯</span>Altro
        </a>
      </nav>

      {more && (
        <Sheet title="Menu" onClose={() => setMore(false)}>
          {groups.map((g) => (
            <div key={g.name || 'top'} style={{ marginBottom: 6 }}>
              {g.name && <div className="navgroup">{g.name}</div>}
              <div className="stack">
                {g.items.map((i) => (
                  <button key={i.to} className={`prow ${section === i.to || pathname === i.to ? 'prow--selected' : ''}`} onClick={() => go(i.to)}>
                    <span className="prow__num" aria-hidden="true">{i.icon}</span>
                    <div className="prow__body"><div className="prow__name">{i.label}</div></div>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <hr style={{ border: 'none', borderTop: '1px solid var(--line-soft)', margin: '16px 0' }} />
          <div className="spread">
            <div>
              <div style={{ fontWeight: 600 }}>{user?.name}</div>
              <small>{ROLES[user?.role] || 'Ruolo non assegnato'}</small>
            </div>
            <Button variant="ghost" size="sm" onClick={logout}>Esci</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
