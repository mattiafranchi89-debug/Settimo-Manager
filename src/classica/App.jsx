import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import stile from './styles.css?inline';
import { useAuth } from '../lib/auth';
import { lazyPage } from '../lib/lazyPage';
import { can } from './lib/permissions';
import { ToastProvider, Loading, Alert } from './components/ui';
import Layout from './components/Layout';
import DashboardClassica from './pages/DashboardClassica';

/**
 * La versione del mister: menu, schermate e grafica com'erano fino al 23 dicembre
 * 2026, prima del rifacimento. La usano solo i ruoli in CLASSIC_UX_ROLES
 * (src/lib/permissions.js); per portarli alla versione di tutti basta toglierli
 * da lì e cancellare questa cartella.
 *
 * Qui dentro ci sono solo pagine, componenti e stile. Dati, permessi, calcoli e
 * notifiche sono quelli di src/lib, gli stessi di tutti: una correzione lì vale
 * anche per il mister.
 */
const pagina = (factory, nome = 'default') => lazyPage(() => factory().then((m) => ({ default: m[nome] })));
const Rosa = pagina(() => import('./pages/Rosa'));
const Allenamenti = pagina(() => import('./pages/Allenamenti'));
const Partite = pagina(() => import('./pages/Partite'));
const SchedaGara = pagina(() => import('./pages/SchedaGara'));
const Convocazioni = pagina(() => import('./pages/Convocazioni'));
const ConvocazioneEditor = pagina(() => import('./pages/ConvocazioneEditor'));
const Formazioni = pagina(() => import('./pages/Formazioni'));
const Calendario = pagina(() => import('./pages/CalendarioClassico'));
const Campionato = pagina(() => import('./pages/Campionato'));
const Impostazioni = pagina(() => import('./pages/Impostazioni'));
const Importa = pagina(() => import('./pages/Importa'));
const Registro = pagina(() => import('./pages/Registro'));
const Analisi = pagina(() => import('./pages/Analisi'));
const Report = pagina(() => import('./pages/Report'));
const Carico = pagina(() => import('./pages/Carico'));
const Avversari = pagina(() => import('./pages/Avversari'));
const Comunicati = pagina(() => import('./pages/Comunicati'));
const Evento = pagina(() => import('./pages/Evento'));
const Cassa = pagina(() => import('./pages/Cassa'));
const Statistiche = pagina(() => import('./pages/registri'), 'Statistiche');
const Documenti = pagina(() => import('./pages/registri'), 'Documenti');
const QuoteMulte = pagina(() => import('./pages/registri'), 'QuoteMulte');

function Se({ perm, children }) {
  const { user } = useAuth();
  return perm.some((p) => can(user?.role, p)) ? children : <Alert level="error">Non hai i permessi per questa sezione.</Alert>;
}

/** Al posto dello stile di tutti, non sopra: le classi hanno gli stessi nomi. */
function useStile() {
  useLayoutEffect(() => {
    const altri = [...document.styleSheets].filter((f) => !f.href || new URL(f.href).origin === window.location.origin).filter((f) => !f.disabled);
    const mio = document.createElement('style');
    mio.textContent = stile;
    document.head.append(mio);
    altri.forEach((f) => { f.disabled = true; });
    return () => { altri.forEach((f) => { f.disabled = false; }); mio.remove(); };
  }, []);
}

export default function Classica() {
  useStile();
  const location = useLocation();
  const [theme, setTheme] = useState(() => localStorage.getItem('sm-theme') || 'light');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sm-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#D40000');
  }, [theme]);
  const solo = (perm, pagina_) => <Se perm={[].concat(perm)}>{pagina_}</Se>;
  return (
    <ToastProvider>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout theme={theme} toggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} />}>
            <Route index element={<DashboardClassica />} />
            <Route path="rosa" element={solo('players.read', <Rosa />)} />
            <Route path="allenamenti" element={solo(['players.read', 'load.write'], <Allenamenti />)} />
            <Route path="partite" element={solo('players.read', <Partite />)} />
            <Route path="partite/:id" element={solo('players.read', <SchedaGara />)} />
            <Route path="convocazioni" element={solo('players.read', <Convocazioni />)} />
            <Route path="convocazioni/nuova" element={solo('callup.draft', <ConvocazioneEditor />)} />
            <Route path="convocazioni/:id" element={solo('players.read', <ConvocazioneEditor />)} />
            <Route path="formazioni" element={solo('lineup.write', <Formazioni />)} />
            <Route path="calendario" element={<Calendario />} />
            <Route path="campionato" element={<Campionato />} />
            <Route path="statistiche" element={solo('players.read', <Statistiche />)} />
            <Route path="avversari" element={solo('scouting.read', <Avversari />)} />
            <Route path="evento/:id" element={solo('players.read', <Evento />)} />
            <Route path="comunicati" element={solo('scouting.read', <Comunicati />)} />
            <Route path="analisi" element={solo('players.read', <Analisi />)} />
            <Route path="report" element={solo('players.read', <Report />)} />
            <Route path="carico" element={solo('load.read', <Carico />)} />
            <Route path="cassa" element={<Cassa />} />
            <Route path="documenti" element={solo('documents.write', <Documenti />)} />
            <Route path="quote" element={solo('finance.read', <QuoteMulte />)} />
            <Route path="importa" element={solo('players.write', <Importa />)} />
            <Route path="registro" element={solo('audit.read', <Registro />)} />
            <Route path="impostazioni" element={<Impostazioni />} />
          </Route>
          <Route path="login" element={<Navigate to={location.state?.from || '/'} replace />} />
          {/* Le presenze si segnano da Allenamenti: una pagina a parte qui non c'è. */}
          <Route path="presenze/*" element={<Navigate to="/allenamenti" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ToastProvider>
  );
}
