import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useClub } from '../lib/db';
import { navFor, tabsFor, moreFor, ROLES, can, sectionOf, sectionTabs, isClassicUx, isPlayerView, isTrainerView } from '../lib/permissions';
import { TestataProvider } from '../lib/testata';
import { Sheet, Button } from './ui';
import Icon from './Icon';
import ErrorBoundary from './ErrorBoundary';
import { setNotifyUser } from '../lib/notify';
import { refreshPushSubscription } from '../lib/push';
import { syncFixtures } from '../lib/fixtures';
import { syncResults } from '../lib/results';
import { ensureUpcomingTrainings } from '../lib/trainings';
import { refreshActiveStats } from '../lib/stats';
import { newVersionAvailable } from '../lib/version';
import { useToast } from './ui';
import { fmtShort, fmtTime } from '../lib/format';
import { inNome } from '../lib/nomi';

export default function Layout({ theme, toggleTheme }) {
  const { user, logout } = useAuth();
  const { club, loading: clubLoading } = useClub();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  const [testata, setTestata] = useState(null);
  const nav = navFor(user?.role, user);
  const tabs = tabsFor(user?.role, user);
  const altro = moreFor(user?.role, user);
  const canCallup = can(user?.role, 'callup.draft');
  const classic = isClassicUx(user?.role);
  // La voce della pagina aperta: quella con lo stesso indirizzo (il mister ha
  // «Allenamenti» nella barra), altrimenti la sezione a cui la pagina appartiene
  // (Calendario su /partite). Nel menu classico vale solo la pagina stessa.
  const own = nav.find((i) => i.to !== '/' && (pathname === i.to || pathname.startsWith(`${i.to}/`)))?.to;
  const section = classic ? pathname : own || sectionOf(pathname);
  const subTabs = sectionTabs(pathname, user?.role);
  const linkClass = (to) => ({ isActive }) => ((to === '/' ? isActive : section === to) ? 'active' : undefined);
  // La Home dello staff si presenta con la settimana; le altre pagine con il nome della società.
  const settimana = pathname === '/' && !classic && !isPlayerView(user?.role) && !isTrainerView(user?.role);
  const saluto = pathname === '/' && isPlayerView(user?.role) && user?.name && !user.name.includes('@') ? `Ciao ${inNome(user.name.trim().split(/\s+/)[0])}` : pathname === '/' && isPlayerView(user?.role) ? 'Home' : '';
  const inAltro = altro.some((i) => i.to === section);

  // Una pagina nuova si legge dall'inizio: senza, si apriva all'altezza a cui era
  // rimasta quella di prima. Tornando indietro la posizione la rimette il browser.
  const navType = useNavigationType();
  useLayoutEffect(() => { if (navType !== 'POP') window.scrollTo(0, 0); }, [pathname, navType]);
  // Barra laterale (computer): tutte le voci, per gruppo.
  const groups = [...new Set(nav.map((i) => i.group || ''))].map((name) => ({ name, items: nav.filter((i) => (i.group || '') === name) }));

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

  // Le conferme brevi stanno sopra al pulsante della pagina, non sopra alla barra che non c'è.
  const lavoro = !!testata?.lavoro;
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-lavoro', lavoro);
    return () => document.documentElement.removeAttribute('data-lavoro');
  }, [lavoro]);

  const go = (to) => { setMore(false); navigate(to); };
  // Senza una pagina precedente nell'app (link aperto da una notifica) la freccia porta alla sezione.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(testata?.indietro || '/'));

  return (
    <div className="app">
      <header className="topbar">
        {testata ? (
          <>
            <button className="topbar__back" onClick={back} aria-label="Indietro"><Icon name="sx" /></button>
            <div className="topbar__titles">
              <h1 className="topbar__page">{testata.titolo}</h1>
              {testata.sotto && <div className="topbar__meta">{testata.sotto}</div>}
            </div>
          </>
        ) : (
          <>
            <img className="topbar__logo" src={club.logoUrl} alt="" onError={(e) => { e.currentTarget.src = '/logo.png'; }} />
            <div className="topbar__titles">
              {settimana || saluto ? <h1 className="topbar__club">{saluto || 'La tua settimana'}</h1> : <div className="topbar__club">{club.clubName}</div>}
              <div className="topbar__meta">{club.teamName} · Stagione {club.season}</div>
            </div>
          </>
        )}
      </header>

      <div className="shell">
        <nav className="sidebar" aria-label="Navigazione principale">
          {/* Il mister prepara la lista dalla partita: qui il pulsante serve a chi la manda. */}
          {canCallup && ['admin', 'team_manager'].includes(user?.role) && (
            <div className="sidebar__cta">
              <Button block icon="plus" onClick={() => navigate('/convocazioni/nuova')}>Nuova convocazione</Button>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.name || 'top'}>
              {g.name && <div className="navgroup">{g.name}</div>}
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={linkClass(i.to)}>
                  <Icon name={i.icon} size={22} />{i.label}
                </NavLink>
              ))}
            </div>
          ))}
          <div className="sidebar__who">
            <div><strong>{user?.name}</strong><small>{ROLES[user?.role] || 'Ruolo non assegnato'}</small></div>
            <Button variant="ghost" size="sm" onClick={logout}>Esci</Button>
          </div>
        </nav>

        <main className="main">
          {update && (
            <div className="updatebar" role="status">
              <span>È disponibile una versione nuova dell'app.</span>
              <Button size="sm" onClick={() => window.location.reload()}>Aggiorna</Button>
            </div>
          )}
          {subTabs.length > 0 && (
            <nav className="subtabs" aria-label="Sezioni" ref={(el) => { const on = el?.querySelector('.subtab--on'); if (on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }}>
              {subTabs.map((t) => (
                <NavLink key={t.to} to={t.to} end className={({ isActive }) => `subtab${isActive ? ' subtab--on' : ''}`}>{t.label}</NavLink>
              ))}
            </nav>
          )}
          <ErrorBoundary>
            <TestataProvider value={setTestata}>
              <Outlet context={{ theme, toggleTheme }} />
            </TestataProvider>
          </ErrorBoundary>
        </main>
      </div>

      {classic && canCallup && (
        <button className="fab" onClick={() => navigate('/convocazioni/nuova')}>Nuova convocazione</button>
      )}

      {/* Cinque voci al massimo: quattro per ruolo più «Altro», che contiene solo ciò che qui non c'è. */}
      <nav className="tabbar" aria-label="Navigazione rapida">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/'} className={linkClass(t.to)}>
            <i className="tabbar__segno"><Icon name={t.icon} /></i><span>{t.short || t.label}</span>
          </NavLink>
        ))}
        {altro.length > 0 && (
          <button type="button" className={inAltro ? 'active' : undefined} aria-haspopup="dialog" onClick={() => setMore(true)}>
            <i className="tabbar__segno"><Icon name="dots" /></i><span>Altro</span>
          </button>
        )}
      </nav>

      {more && (
        <Sheet title="Altro" onClose={() => setMore(false)}>
          <div className="stack" style={{ gap: 8 }}>
            {altro.map((i) => (
              <button key={i.to} className={`prow ${section === i.to ? 'prow--selected' : ''}`} onClick={() => go(i.to)}>
                <Icon name={i.icon} />
                <span className="prow__body"><span className="prow__name">{i.label}</span></span>
                <Icon name="dx" size={20} />
              </button>
            ))}
          </div>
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
