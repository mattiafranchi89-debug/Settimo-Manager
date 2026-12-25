import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useBranding } from '../lib/db';
import { isIos, isStandalone } from '../lib/push';
import { Button, Field, Input, Alert, Loading } from '../components/ui';
import Icon from '../components/Icon';

export default function Login() {
  const { user, loading, login, register, resetPassword, authError } = useAuth();
  const club = useBranding();
  // Chi inquadra il QR dell'orologio senza aver fatto l'accesso: dopo si torna lì, col codice.
  const from = useLocation().state?.from;
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [noEmail, setNoEmail] = useState(false);
  // Su iPhone l'app sulla schermata Home non conosce l'accesso fatto in Safari:
  // chi si registrava prima di aggiungerla doveva entrare due volte.
  const [here, setHere] = useState(false);
  const addFirst = mode === 'register' && !registered && !here && isIos() && !isStandalone();

  if (loading) return <Loading />;
  if (user) return <Navigate to={from?.pathname === '/orologio' ? `/orologio${from.hash || ''}` : '/'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    if (mode === 'login') {
      await login(email.trim(), password);
    } else if (await register(name.trim(), email.trim(), password)) {
      setRegistered(true);
    }
    setBusy(false);
  };

  return (
    <div className="login">
      <form className="login__card" onSubmit={submit}>
        <img className="login__logo" src={club.logoUrl} alt="" onError={(e) => { e.currentTarget.src = '/logo.png'; }} />
        <h1 className="login__title">{club.clubName}</h1>
        <p className="login__sub">Team Manager · Stagione {club.season}</p>

        {authError && <Alert level="error">{authError}</Alert>}
        {sent && <Alert level="ok">Ti abbiamo inviato il link per reimpostare la password.</Alert>}
        {registered && (
          <Alert level="ok">
            Account creato. Un responsabile deve abilitarti: riceverai accesso a breve, poi entra con queste credenziali.
          </Alert>
        )}

        {addFirst && (
          <>
            <h2 style={{ marginBottom: 4 }}>Prima metti l'app sulla schermata Home</h2>
            <p>Così ti registri una volta sola e ricevi gli avvisi.</p>
            <ol className="passi">
              <li><span>Tocca <b>Condividi</b> <Icon name="up" size={20} inline />, il quadrato con la freccia. Se non lo vedi è nei tre puntini.</span></li>
              <li><span>Scegli <b>Aggiungi alla schermata Home</b>.</span></li>
              <li><span>Apri l'app dalla nuova icona e tocca <b>Registrati</b>.</span></li>
            </ol>
            <Button type="button" variant="secondary" block onClick={() => setHere(true)}>Registrati qui, senza icona</Button>
          </>
        )}

        {!registered && !addFirst && (
          <>
            {mode === 'register' && (
              <Field label="Nome e cognome">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={3} placeholder="Mario Rossi" />
              </Field>
            )}
            <Field label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                autoComplete="username" required placeholder="nome@esempio.it" />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'Almeno 6 caratteri.' : undefined}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={6} />
            </Field>

            <Button type="submit" block disabled={busy}>
              {busy ? 'Attendi…' : mode === 'login' ? 'Accedi' : 'Crea account'}
            </Button>
          </>
        )}

        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <button type="button" className="btn btn--ghost btn--sm" style={{ border: 'none' }}
            onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setRegistered(false); }}>
            {mode === 'login' ? 'Non hai un account? Registrati' : 'Hai già un account? Accedi'}
          </button>
        </div>

        {mode === 'login' && (
          <div style={{ textAlign: 'center' }}>
            <button type="button" className="btn btn--ghost btn--sm" style={{ border: 'none' }}
              onClick={async () => { setNoEmail(!email.trim()); if (email.trim() && (await resetPassword(email.trim()))) setSent(true); }}>
              Password dimenticata
            </button>
            {noEmail && !email.trim() && <p role="status">Scrivi la tua email qui sopra, poi tocca di nuovo «Password dimenticata».</p>}
          </div>
        )}
      </form>
    </div>
  );
}
