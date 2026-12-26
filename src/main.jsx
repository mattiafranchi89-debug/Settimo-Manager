import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import './styles.css';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider, Loading, Alert, Button, Card, Empty } from './components/ui';
import { can, isPlayerView, isClassicUx, isTrainerView, pathAllowed, playerRedirect } from './lib/permissions';
import { configMissing } from './lib/firebase';
import { registerServiceWorker } from './lib/push';

import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import DashboardClassica from './pages/DashboardClassica';

/**
 * Dopo un rilascio il browser può avere in cache la pagina vecchia, che punta
 * a file non più esistenti. In quel caso ricarica una volta sola, così prende
 * la versione nuova invece di mostrare un errore.
 */
const RELOAD_FLAG = 'sm-chunk-reload';
const lazyPage = (factory) =>
  lazy(() =>
    factory()
      .then((m) => { sessionStorage.removeItem(RELOAD_FLAG); return m; })
      .catch((err) => {
        // Senza rete ricaricare lascia una pagina bianca: si aspetta la linea.
        if (navigator.onLine === false) return { default: SenzaRete };
        if (!sessionStorage.getItem(RELOAD_FLAG)) {
          sessionStorage.setItem(RELOAD_FLAG, '1');
          window.location.reload();
          return new Promise(() => {}); // la pagina si sta ricaricando
        }
        throw err;
      })
  );

/** Una pagina mai aperta non si può scaricare senza rete: lo dice, e si apre da sola quando torna. */
function SenzaRete() {
  useEffect(() => {
    const riapri = () => window.location.reload();
    if (navigator.onLine) riapri();
    window.addEventListener('online', riapri);
    return () => window.removeEventListener('online', riapri);
  }, []);
  return (
    <Card>
      <Empty title="Sei senza rete">Questa pagina si apre da sola appena torna la linea. Quello che hai salvato è al sicuro sul telefono.</Empty>
    </Card>
  );
}

// Loaded on demand: a player opening the calendar never downloads the
// call-up editor, the import screen or the match sheet.
const Rosa = lazyPage(() => import('./pages/Rosa'));
const Allenamenti = lazyPage(() => import('./pages/Allenamenti'));
const Partite = lazyPage(() => import('./pages/Partite'));
const SchedaGara = lazyPage(() => import('./pages/SchedaGara'));
const Orologio = lazyPage(() => import('./pages/Orologio'));
const Convocazioni = lazyPage(() => import('./pages/Convocazioni'));
const ConvocazioneEditor = lazyPage(() => import('./pages/ConvocazioneEditor'));
const Formazioni = lazyPage(() => import('./pages/Formazioni'));
const Calendario = lazyPage(() => import('./pages/Calendario'));
const CalendarioClassico = lazyPage(() => import('./pages/CalendarioClassico'));
const Campionato = lazyPage(() => import('./pages/Campionato'));
const Impostazioni = lazyPage(() => import('./pages/Impostazioni'));
const Importa = lazyPage(() => import('./pages/Importa'));
const Diagnostica = lazyPage(() => import('./pages/Diagnostica'));
const Registro = lazyPage(() => import('./pages/Registro'));
const Analisi = lazyPage(() => import('./pages/Analisi'));
const Report = lazyPage(() => import('./pages/Report'));
const Carico = lazyPage(() => import('./pages/Carico'));
const Avversari = lazyPage(() => import('./pages/Avversari'));
const Comunicati = lazyPage(() => import('./pages/Comunicati'));
const Evento = lazyPage(() => import('./pages/Evento'));
const Presenze = lazyPage(() => import('./pages/Presenze'));
const MiaPagina = lazyPage(() => import('./pages/MiaPagina'));
const Cassa = lazyPage(() => import('./pages/Cassa'));
const HomeGiocatore = lazyPage(() => import('./pages/HomeGiocatore'));
const HomePreparatore = lazyPage(() => import('./pages/HomePreparatore'));
const Squadra = lazyPage(() => import('./pages/Squadra'));
const Statistiche = lazyPage(() => import('./pages/registri').then((m) => ({ default: m.Statistiche })));
const Documenti = lazyPage(() => import('./pages/registri').then((m) => ({ default: m.Documenti })));
const QuoteMulte = lazyPage(() => import('./pages/registri').then((m) => ({ default: m.QuoteMulte })));

/**
 * Chi non può ancora entrare: cosa succede e cosa deve fare, in parole semplici.
 * L'account è ascoltato in diretta, quindi la pagina si apre da sola. I dati
 * tecnici restano a portata di mano, per chi deve capire cosa non va.
 */
function Attesa({ user, error, info, logout }) {
  const offline = info?.fromCache;
  return (
    <div className="login">
      <div className="login__card">
        <img className="login__logo" src="/logo.png" alt="" />
        <h1 className="login__title" style={{ textTransform: 'none' }}>{error || offline ? 'Non riesco a controllare' : info?.revoked ? 'Accesso chiuso' : 'Ci siamo quasi'}</h1>
        {error ? (
          <p>Non riesco a leggere il tuo account. Può essere la connessione o un problema del momento: riprova fra poco. Se continua, manda a un responsabile i dettagli qui sotto.</p>
        ) : offline ? (
          <p>Sei senza rete, quindi non so se il tuo account è già attivo. Appena torna il campo questa pagina si aggiorna da sola.</p>
        ) : info?.revoked ? (
          <p>Un responsabile della squadra ha disattivato questo account. Se pensi sia un errore, scrivigli.</p>
        ) : (
          <>
            <p>La registrazione è fatta. Ora un responsabile della squadra deve abilitarti.</p>
            <p>Non devi fare altro: questa pagina si apre da sola appena succede.</p>
          </>
        )}
        <Button variant="ghost" block onClick={logout}>Esci e cambia account</Button>
        <details style={{ marginTop: 16 }}>
          <summary>Dettagli per chi ti aiuta</summary>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', wordBreak: 'break-all' }}>
            <div>Email: {user.email}</div>
            <div>UID: {user.uid}</div>
            {error && <div>Errore: {error.code || error.message}</div>}
            <div>Profilo letto da: {offline ? 'memoria del telefono' : 'server'}</div>
            <div>Documento trovato: {info?.exists ? 'sì' : 'no'}</div>
            <div>active: {JSON.stringify(info?.active ?? null)} · role: {JSON.stringify(info?.role ?? null)}</div>
          </div>
        </details>
      </div>
    </div>
  );
}

function Protected({ perm, children }) {
  const { user, loading, profileError, profileInfo, logout } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (!user.active) {
    return <Attesa user={user} error={profileError} info={profileInfo} logout={logout} />;
  }
  // Il preparatore atletico vede solo le sue pagine: ogni altra torna alla Home.
  if (!pathAllowed(user.role, location.pathname)) return <Navigate to="/" replace />;
  // Un giocatore che tocca una notifica arriva alla sua pagina, non a un divieto.
  const mine = playerRedirect(user.role, location.pathname, user);
  if (mine) return <Navigate to={mine} replace />;
  // Più permessi: basta averne uno.
  if (perm && ![].concat(perm).some((p) => can(user.role, p))) {
    return <Alert level="error">Non hai i permessi per questa sezione.</Alert>;
  }
  return children;
}

/** Staff e giocatori entrano dalla stessa porta ma in due stanze diverse. */
function Home() {
  const { user } = useAuth();
  if (isPlayerView(user?.role)) return <HomeGiocatore />;
  if (isTrainerView(user?.role)) return <HomePreparatore />;
  return isClassicUx(user?.role) ? <DashboardClassica /> : <Dashboard />;
}

/** Calendario: versione del 9 ottobre per chi usa l'esperienza classica. */
function CalendarioPage() {
  const { user } = useAuth();
  return isClassicUx(user?.role) ? <CalendarioClassico /> : <Calendario />;
}

function Shell() {
  const [theme, setTheme] = useState(() => localStorage.getItem('sm-theme') || 'light');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sm-theme', theme);
    // La fascia in alto del telefono prende il colore dello sfondo.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0C1322' : '#E6ECF2');
  }, [theme]);
  useEffect(hideSplash, []);
  return <Layout theme={theme} toggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} />;
}

function App() {
  useEffect(hideSplash, []);
  if (configMissing) {
    return (
      <div className="login">
        <div className="login__card">
          <img className="login__logo" src="/logo.png" alt="" />
          <h1 className="login__title">Configurazione mancante</h1>
          <p className="login__sub">Copia <code>.env.example</code> in <code>.env</code> e inserisci le chiavi del progetto Firebase, poi riavvia <code>npm run dev</code>.</p>
        </div>
      </div>
    );
  }
  return (
    <Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><Shell /></Protected>}>
        <Route index element={<Home />} />
        <Route path="rosa" element={<Protected perm="players.read"><Rosa /></Protected>} />
        <Route path="allenamenti" element={<Protected perm={['players.read', 'load.write']}><Allenamenti /></Protected>} />
        <Route path="presenze/:id" element={<Protected perm="attendance.write"><Presenze /></Protected>} />
        <Route path="partite" element={<Protected perm="players.read"><Partite /></Protected>} />
        <Route path="partite/:id" element={<Protected perm="players.read"><SchedaGara /></Protected>} />
        {/* Ci porta il codice QR di Settimo Gara, l'app dell'orologio. */}
        <Route path="orologio" element={<Protected perm="matchstats.write"><Orologio /></Protected>} />
        <Route path="convocazioni" element={<Protected perm="players.read"><Convocazioni /></Protected>} />
        <Route path="convocazioni/nuova" element={<Protected perm="callup.draft"><ConvocazioneEditor /></Protected>} />
        <Route path="convocazioni/:id" element={<Protected perm="players.read"><ConvocazioneEditor /></Protected>} />
        {/* Raggiungibile solo dal pulsante della convocazione, non dal menu. */}
        <Route path="formazioni" element={<Protected perm="lineup.read"><Formazioni /></Protected>} />
        <Route path="calendario" element={<CalendarioPage />} />
        <Route path="campionato" element={<Campionato />} />
        <Route path="statistiche" element={<Protected perm="players.read"><Statistiche /></Protected>} />
        <Route path="avversari" element={<Protected perm="scouting.read"><Avversari /></Protected>} />
        <Route path="evento/:id" element={<Protected perm="players.read"><Evento /></Protected>} />
        <Route path="comunicati" element={<Protected perm="scouting.read"><Comunicati /></Protected>} />
        <Route path="analisi" element={<Protected perm="players.read"><Analisi /></Protected>} />
        {/* Raggiungibile dal pulsante in Analisi. */}
        <Route path="report" element={<Protected perm="players.read"><Report /></Protected>} />
        <Route path="carico" element={<Protected perm="load.read"><Carico /></Protected>} />
        <Route path="io" element={<MiaPagina />} />
        <Route path="cassa" element={<Cassa />} />
        <Route path="squadra" element={<Squadra />} />
        <Route path="documenti" element={<Protected perm="documents.write"><Documenti /></Protected>} />
        <Route path="quote" element={<Protected perm="finance.read"><QuoteMulte /></Protected>} />
        <Route path="importa" element={<Protected perm="players.write"><Importa /></Protected>} />
        <Route path="registro" element={<Protected perm="audit.read"><Registro /></Protected>} />
        <Route path="diagnostica" element={<Protected perm="club.manage"><Diagnostica /></Protected>} />
        <Route path="impostazioni" element={<Impostazioni />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}

/** Toglie la schermata di apertura una volta che l'interfaccia è pronta. */
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  el.classList.add('is-hidden');
  setTimeout(() => el.remove(), 300);
}

registerServiceWorker();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ErrorBoundary>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
