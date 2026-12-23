import { useEffect, useState } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { writeBatch, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getDocs, collection } from 'firebase/firestore';
import { downloadCsv, normName } from '../lib/bulk';
import { refreshStats } from '../lib/stats';
import { parseThresholds, LEAGUE_THRESHOLDS } from '../lib/discipline';
import { CLUB_STAFF } from '../lib/staffDiscipline';
import { MODULES } from '../lib/modules';
import { ConfirmDialog } from '../components/ui';
import { dayIso } from '../lib/format';
import { BACKUP_COLLECTIONS, BACKUP_SUBCOLLECTIONS, backupRows } from '../lib/backup';
import { rolloverPatch } from '../lib/season';
import { errorText } from './Rosa';
import { storage } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useClub, useCollection, setDocument, updateDocument, serverTimestamp, audit, DEFAULT_CLUB, publicSettings } from '../lib/db';
import PushCard, { TRAINER_PUSH } from '../components/PushCard';
import { isStaff, TOOLS, can as canDo, isClassicUx, isTrainerView } from '../lib/permissions';
import { useNavigate as useNav, useOutletContext } from 'react-router-dom';
import { Card, Button, Field, Input, Select, Badge, Alert, Loading, useToast } from '../components/ui';
import Icon from '../components/Icon';
import { ROLES } from '../lib/permissions';
import { can } from '../lib/permissions';

const MAX_LOGO = 2 * 1024 * 1024;
// Voce del menu dei ruoli che toglie l'accesso invece di cambiare ruolo.
const OFF = '__revocato';
const OK_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];

export default function Impostazioni() {
  const { user, logout } = useAuth();
  const { club, loading } = useClub();
  const toast = useToast();
  const isAdmin = can(user?.role, 'club.manage');

  const [form, setForm] = useState(club);
  const [uploading, setUploading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [exporting, setExporting] = useState('');
  const [newSeason, setNewSeason] = useState('');
  const [rolling, setRolling] = useState(false);

  /**
   * Cambio stagione: storico e squalifiche da scontare nella scheda di ognuno,
   * contatori della nuova stagione, e solo alla fine l'etichetta. In
   * quest'ordine, se un passaggio non riesce si può ripetere: prima l'etichetta
   * cambiava subito e il pulsante restava bloccato a metà lavoro. Le
   * squalifiche non scontate restano (il residuo si sconta nella nuova
   * stagione); partite, presenze e schede gara restano con la loro stagione.
   */
  const startSeason = async () => {
    setRolling(true);
    const next = newSeason.trim();
    const from = club.season;
    try {
      const day = dayIso(new Date());
      await Promise.all(players.map((p) => {
        const patch = rolloverPatch(p, club, from, day);
        return patch ? updateDocument('players', p.id, patch) : null;
      }));
      await refreshStats(players, next);
      await setDocument('config', 'club', { season: next, updatedAt: serverTimestamp() });
      await setDocument('config', 'branding', { season: next });
      await audit(user, 'season.start', next, { from, players: players.length });
      toast(`Stagione ${next} avviata: contatori azzerati`);
      setNewSeason('');
    } catch (e) { toast(errorText(e), 'error'); }
    setRolling(false);
  };

  /** Primo avvio senza computer: solo le impostazioni di partenza della società, mai nomi di giocatori. */
  const loadDefaults = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'config', 'club'), { ...DEFAULT_CLUB, updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(db, 'config', 'branding'), { clubName: DEFAULT_CLUB.clubName, season: DEFAULT_CLUB.season, logoUrl: DEFAULT_CLUB.logoUrl }, { merge: true });
      await batch.commit();
      await audit(user, 'seed.club', 'config/club');
      toast('Impostazioni di partenza caricate');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setSeeding(false);
  };
  useEffect(() => { setForm(club); }, [club]);

  const { data: users } = useCollection('users', [], isAdmin);
  const { data: players } = useCollection('players', [], isAdmin);

  // In attesa: registrati e mai abilitati. Chi ha avuto l'accesso revocato non
  // rientra con «abilita tutti».
  const pending = users.filter((u) => u.active === false && !u.revokedAt);


  /**
   * Dà accesso a chi è in attesa. Il collegamento al giocatore lo decide solo
   * chi approva: si riscrive sempre, anche vuoto, così non resta un valore
   * scritto da chi si è registrato.
   */
  const approve = async (list, role, playerId = '') => {
    try {
      await Promise.all(list.map((u) => updateDocument('users', u.id, { role, active: true, revokedAt: null, playerId })));
      if (list.length === 1) await audit(user, 'user.role', list[0].id, { role, ...(playerId ? { playerId } : {}) });
      else await audit(user, 'users.bulk_approve', role, { count: list.length });
      toast(list.length === 1 ? `${list[0].name || list[0].email} abilitato come ${ROLES[role]}` : `${list.length} utenti abilitati come ${ROLES[role]}`);
    } catch (e) { toast(errorText(e), 'error'); }
  };

  /**
   * Firestore has no automatic backups on the free plan: this writes the whole
   * database to CSV files you can keep on Drive.
   */
  const exportAll = async () => {
    setExporting('in corso');
    const day = dayIso(new Date());
    const failed = [];
    let files = 0;
    const ids = {};
    const write = async (name, docs) => {
      if (!docs.length) return;
      const { headers, rows } = backupRows(docs);
      downloadCsv(`${name}-${day}.csv`, headers, rows);
      files++;
      await new Promise((r) => { setTimeout(r, 400); }); // browsers throttle rapid downloads
    };
    // Una raccolta che non si legge non ferma le altre: si dice alla fine quale manca.
    for (const name of BACKUP_COLLECTIONS) {
      try {
        const snap = await getDocs(collection(db, name));
        ids[name] = snap.docs.map((d) => d.id);
        await write(name, snap.docs.map((d) => ({ id: d.id, data: d.data() })));
      } catch {
        failed.push(name);
      }
    }
    for (const [parent, sub] of BACKUP_SUBCOLLECTIONS) {
      try {
        const found = await Promise.all((ids[parent] || []).map(async (id) => (await getDocs(collection(db, parent, id, sub))).docs.map((d) => ({ id: `${id}/${d.id}`, data: d.data() }))));
        await write(`${parent}-${sub}`, found.flat());
      } catch {
        failed.push(`${parent}-${sub}`);
      }
    }
    try { await audit(user, 'backup.export', 'all', { files, failed }); } catch { /* il backup è già scaricato */ }
    if (failed.length) toast(`Esportati ${files} file; non letti: ${failed.join(', ')}. Riprova più tardi.`, 'error');
    else toast(`Esportazione completata: ${files} file, controlla i download`);
    setExporting('');
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setStaff = (k) => (e) => setForm((f) => ({ ...f, staff: { ...f.staff, [k]: e.target.value } }));

  const save = async () => {
    try {
    await setDocument('config', 'club', { ...form, maxCallup: Number(form.maxCallup) || 20, cardThresholds: parseThresholds(form.cardThresholds) || LEAGUE_THRESHOLDS, cupCardsPerSuspension: Number(form.cupCardsPerSuspension) || 2, updatedAt: serverTimestamp() });
    // Copia pubblica per giocatori e sola lettura (cassa, voto MVP, girone).
    await setDocument('config', 'branding', publicSettings(form));
    // Classifica della cassa disattivata: via subito anche i nomi già pubblicati (se la cassa esiste).
    if (form.cassaClassifica === false) await updateDocument('config', 'cassa', { contributors: [] }).catch(() => {});
    await audit(user, 'club.update', 'config/club');
    toast('Configurazione salvata');
    } catch (e) { toast(errorText(e), 'error'); }
  };

  const uploadLogo = async (file) => {
    if (!file) return;
    if (!OK_TYPES.includes(file.type)) return toast('Formato non supportato: usa PNG, JPG, SVG o WebP', 'error');
    if (file.size > MAX_LOGO) return toast('File troppo grande: massimo 2 MB', 'error');
    setUploading(true);
    try {
      const r = ref(storage, `club/logo-${Date.now()}-${file.name}`);
      await uploadBytes(r, file);
      const url = await getDownloadURL(r);
      setForm((f) => ({ ...f, logoUrl: url }));
      await setDocument('config', 'club', { logoUrl: url, updatedAt: serverTimestamp() });
      await setDocument('config', 'branding', publicSettings({ ...form, logoUrl: url }));
      toast('Logo aggiornato');
    } catch {
      toast('Caricamento non riuscito. Verifica le regole di Storage.', 'error');
    }
    setUploading(false);
  };

  if (loading) return <Loading />;

  if (!isAdmin) {
    return (
      <>
        <div className="pagehead"><div><h1>Account e notifiche</h1></div></div>
        {isTrainerView(user.role)
          ? <PushCard staff={false} text={TRAINER_PUSH} />
          : <PushCard staff={isStaff(user.role)} />}
        <Aspetto />
        <Card title="Il tuo account">
          <div className="prow prow--flat"><span className="prow__body"><span className="prow__name">{user.name}</span><span className="prow__meta"><span>{user.email}</span><span>{ROLES[user.role]}</span></span></span></div>
          <Button variant="secondary" onClick={logout} style={{ marginTop: 8 }}>Esci</Button>
        </Card>
        <ToolsCard role={user.role} />
      </>
    );
  }

  return (
    <>
      <div className="pagehead">
        <div><h1>Impostazioni</h1><p>Identità società, staff e regole di default</p></div>
        <Button size="sm" onClick={save}>Salva</Button>
      </div>

      {/* Chi aspetta l'accesso viene prima di tutto: dalla Home si arriva qui. */}
      {pending.length > 0 && <PendingUsers pending={pending} players={players} onApprove={approve} />}

      <PushCard admin />
      <Aspetto />
      <ToolsCard role={user.role} />

      {players.length === 0 && (
        <Card title="Primo avvio">
          <p>La rosa è vuota. Caricala da un file CSV: il modello da compilare si scarica nella stessa pagina.</p>
          <div className="btnrow">
            <Button as="a" href="/importa?tipo=giocatori">Importa la rosa</Button>
            <Button variant="secondary" onClick={loadDefaults} disabled={seeding}>{seeding ? 'Carico…' : 'Carica le impostazioni di partenza'}</Button>
          </div>
        </Card>
      )}

      <Card title="Identità">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 14 }}>
          <img src={form.logoUrl} alt="" style={{ height: 62 }} onError={(e) => { e.currentTarget.src = '/logo.png'; }} />
          <div>
            <label className="btn btn--secondary btn--sm" style={{ cursor: 'pointer' }}>
              {uploading ? 'Carico…' : 'Carica logo'}
              <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden
                onChange={(e) => uploadLogo(e.target.files?.[0])} />
            </label>
            <div className="field__hint">PNG, JPG, SVG o WebP fino a 2 MB. Le proporzioni restano invariate.</div>
          </div>
        </div>
        <div className="row2">
          <Field label="Nome società"><Input value={form.clubName} onChange={set('clubName')} /></Field>
          <Field label="Squadra"><Input value={form.teamName} onChange={set('teamName')} /></Field>
        </div>
        <div className="row2">
          <Field label="Stagione"><Input value={form.season} onChange={set('season')} /></Field>
          <Field label="Modulo di riferimento" hint="Quello da cui parte ogni nuova formazione.">
            <Select value={MODULES[form.defaultModule] ? form.defaultModule : '4-3-1-2'} onChange={set('defaultModule')} options={Object.keys(MODULES)} />
          </Field>
        </div>
        <Field label="Frase di chiusura dei messaggi"><Input value={form.closingLine} onChange={set('closingLine')} /></Field>
      </Card>

      <Card title="Staff">
        {Object.entries(CLUB_STAFF).map(([k, { label }]) => (
          <Field key={k} label={label}><Input value={form.staff?.[k] || ''} onChange={setStaff(k)} /></Field>
        ))}
        <p><small>Nome e cognome come sul tesserino: servono anche per i cartellini allo staff nella scheda gara e per riconoscere ammonizioni e squalifiche nei comunicati CRL.</small></p>
      </Card>

      <Card title="Default di gara">
        <Field label="Impianto di casa"><Input value={form.homeStadium} onChange={set('homeStadium')} /></Field>
        <div className="row2">
          <Field label="Massimo convocati"><Input type="number" min="11" max="30" value={form.maxCallup} onChange={set('maxCallup')} /></Field>
          <Field label="Squalifica alla N-esima ammonizione · campionato" hint="Prima Categoria: 5, 9, 12, 14, 15 (dopo l'ultima, a ogni ammonizione). Un'espulsione squalifica sempre.">
            <Input value={Array.isArray(form.cardThresholds) ? form.cardThresholds.join(', ') : form.cardThresholds ?? ''} onChange={set('cardThresholds')} />
          </Field>
          <Field label="Ammonizioni per squalifica · Coppa Lombardia" hint="Coppa: 2. Non fa cumulo con il campionato.">
            <Input type="number" min="1" max="10" value={form.cupCardsPerSuspension ?? 2} onChange={set('cupCardsPerSuspension')} />
          </Field>
        </div>
        <Field label="Competizioni" hint="Separate da virgola.">
          <Input value={(form.competitions || []).join(', ')}
            onChange={(e) => setForm((f) => ({ ...f, competitions: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }))} />
        </Field>
        <div className="row2">
          <Field label="Giorni di allenamento" hint="Iniziali: Do Lu Ma Me Gi Ve Sa.">
            <Input value={(form.trainingDays || []).map((d) => ['Do', 'Lu', 'Ma', 'Me', 'Gi', 'Ve', 'Sa'][d]).join(' ')} readOnly />
          </Field>
          <Field label="Orario abituale">
            <Input type="time" value={form.trainingTime || '19:15'} onChange={set('trainingTime')} />
          </Field>
        </div>
        <div className="chiprow">
          {['Do', 'Lu', 'Ma', 'Me', 'Gi', 'Ve', 'Sa'].map((d, i) => {
            const on = (form.trainingDays || []).includes(i);
            return (
              <button key={d} className={`chip ${on ? 'chip--on' : ''}`}
                onClick={() => setForm((f) => ({
                  ...f,
                  trainingDays: on
                    ? (f.trainingDays || []).filter((x) => x !== i)
                    : [...(f.trainingDays || []), i].sort()
                }))}>
                {d}
              </button>
            );
          })}
        </div>

        <Field label="Campi di allenamento" hint="Separati da virgola.">
          <Input value={(form.trainingLocations || []).join(', ')}
            onChange={(e) => setForm((f) => ({ ...f, trainingLocations: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }))} />
        </Field>
      </Card>

      <Card title="Come aggiungere una persona">
        <ol style={{ paddingLeft: 20, margin: '0 0 8px' }}>
          <li>Mandagli l'indirizzo dell'app: nella pagina di accesso tocca <strong>Registrati</strong> e sceglie da sé email e password.</li>
          <li>Comparirà in cima a questa pagina, e fra le cose da fare nella Home: scegli il ruolo e tocca «Abilita».</li>
          <li>Se è un giocatore, nello stesso punto collegalo alla sua scheda della rosa.</li>
          <li>Abilita solo chi conosci: chiunque può registrarsi, con il nome che vuole.</li>
        </ol>
        <p><small>Chi non ha ancora un ruolo vede solo un avviso di attesa. Le password si cambiano da soli con "Password dimenticata" nella pagina di accesso.</small></p>
      </Card>

      <Card title="Invio dei messaggi">
        <Field label="Gruppo WhatsApp della squadra"
          hint="Il link di invito del gruppo. La convocazione viene copiata e il gruppo si apre: basta tenere premuto e incollare.">
          <Input value={form.groupLink || ''} onChange={set('groupLink')} placeholder="https://chat.whatsapp.com/..." />
        </Field>
        <Field label="Nome di chi riceve la convocazione" hint="Compare sul primo pulsante della convocazione. Vuoto: si usa il destinatario della distinta.">
          <Input value={form.convocazioneNome || ''} onChange={set('convocazioneNome')} placeholder="Mattia" />
        </Field>
        <Field label="WhatsApp di chi riceve la convocazione" hint="Solo cifre con prefisso: 393331234567.">
          <Input value={form.convocazionePhone || ''} onChange={set('convocazionePhone')} placeholder="393331234567" inputMode="numeric" />
        </Field>
        <Field label="Nome di chi compila la distinta" hint="Compare sul pulsante di invio, così sai a chi stai mandando.">
          <Input value={form.distintaNome || ''} onChange={set('distintaNome')} placeholder="Mattia" />
        </Field>
        <Field label="WhatsApp di chi compila la distinta"
          hint="Solo cifre con prefisso, senza + né spazi: 393331234567. È questo numero a ricevere la formazione, non il nome indicato nello staff.">
          <Input value={form.distintaPhone || ''} onChange={set('distintaPhone')} placeholder="393331234567" inputMode="numeric" />
        </Field>
        <p><small>WhatsApp non consente di precompilare un messaggio in un gruppo: per la convocazione il testo viene copiato negli appunti e il gruppo aperto. Per la distinta, che va a un numero singolo, il messaggio arriva già scritto.</small></p>
      </Card>

      <Card title="Cassa multe e voto">
        <Field label="A cosa serve la cassa multe" hint="Compare nella pagina Cassa visibile a tutta la squadra.">
          <Input value={form.cassaScopo || ''} onChange={set('cassaScopo')} placeholder="Cena di fine stagione" />
        </Field>
        <div className="stack">
          <button className={`prow ${form.cassaClassifica !== false ? 'prow--selected' : ''}`} onClick={() => setForm((f) => ({ ...f, cassaClassifica: !(f.cassaClassifica !== false) }))}>
            <span className="prow__check">{form.cassaClassifica !== false ? '✓' : ''}</span>
            <span className="prow__body"><span className="prow__name">Mostra chi ha contribuito di più</span><span className="prow__meta"><span>Solo importi, mai le causali</span></span></span>
          </button>
          <button className={`prow ${form.mvpEnabled !== false ? 'prow--selected' : ''}`} onClick={() => setForm((f) => ({ ...f, mvpEnabled: !(f.mvpEnabled !== false) }))}>
            <span className="prow__check">{form.mvpEnabled !== false ? '✓' : ''}</span>
            <span className="prow__body"><span className="prow__name">Voto del migliore in campo</span><span className="prow__meta"><span>I compagni non vedono chi ha votato chi; il risultato lo pubblica lo staff</span></span></span>
          </button>
        </div>
      </Card>

      <Card title="Campionato (Tuttocampo)">
        <Field label="Codice girone"
          hint="È la parte finale dell'indirizzo dei widget: .../WidgetV2/Classifica/CODICE. Cambia a ogni stagione.">
          <Input value={form.tuttocampoId || ''} onChange={set('tuttocampoId')} placeholder="bc1d2cc7-2af1-4ed3-bf50-b4c12bf0afaa" />
        </Field>
        <p><small>Serve per risultati, classifica e marcatori di Tuttocampo nella pagina Campionato. Vuoto: la pagina resta, senza quei riquadri.</small></p>
      </Card>

      <Card title="Cambio stagione">
        <p>A fine campionato: la nuova etichetta parte da zero con presenze, minuti e cartellini, mentre tutto lo storico resta consultabile. Prima fai un backup.</p>
        <Field label="Nuova stagione" hint="Formato 2027/2028. Poi archivia dalla Rosa chi non resta e carica i nuovi."><Input value={newSeason} onChange={(e) => setNewSeason(e.target.value)} placeholder="2027/2028" /></Field>
        <Button variant="danger" disabled={rolling || !/^\d{4}\/\d{4}$/.test(newSeason.trim()) || newSeason.trim() === club.season}
          onClick={() => setRolling('ask')}>
          {rolling === true ? 'Avvio…' : `Avvia la stagione ${newSeason.trim() || '…'}`}
        </Button>
        {rolling === 'ask' && (
          <ConfirmDialog title={`Avviare la stagione ${newSeason.trim()}?`} destructive confirmLabel="Avvia"
            message="I contatori di tutti i giocatori tornano a zero e le diffide si azzerano. Le squalifiche non ancora scontate restano: il residuo si sconta nella nuova stagione. Le partite e le presenze della stagione attuale non vengono toccate. Hai fatto il backup?"
            onConfirm={startSeason} onClose={() => setRolling(false)} />
        )}
      </Card>

      <Card title="Backup dei dati">
        <p>Firestore non fa copie automatiche sul piano gratuito. Questa esportazione scarica un file CSV per ogni raccolta: conservali su Drive una volta al mese, in una cartella solo tua. Contengono anche infortuni, contatti e numeri di documento.</p>
        <Button variant="secondary" onClick={exportAll} disabled={!!exporting}>
          {exporting ? 'Esporto…' : 'Esporta tutto in CSV'}
        </Button>
        <p><small>Il browser chiederà di consentire download multipli: accetta. Importi in centesimi (15000 = 150 €), date e ore italiane.</small></p>
      </Card>

      <Card title="Utenti e ruoli">
        <div className="plist">
          {/* Chi è in attesa si abilita dal riquadro sopra, scegliendo il ruolo. */}
          {users.filter((u) => !pending.includes(u)).sort((a, b) => (a.active === false ? 1 : 0) - (b.active === false ? 1 : 0)).map((u) => (
            <div key={u.id} className="prow" style={{ flexWrap: 'wrap' }}>
              <span className="prow__body">
                <span className="prow__name">{u.name || u.email}</span>
                <span className="prow__meta"><span>{u.email}</span>{u.active === false && <span>accesso revocato</span>}</span>
              </span>
              <div className="btnrow" style={{ gap: 6 }}>
                <Select value={u.active === false ? OFF : u.role || 'player'} style={{ minHeight: 44, width: 'auto' }}
                  onChange={async (e) => {
                    // Chi lascia la squadra perde l'accesso: un ruolo qualsiasi resterebbe attivo.
                    const off = e.target.value === OFF;
                    try {
                      await updateDocument('users', u.id, off ? { active: false, revokedAt: serverTimestamp() } : { role: e.target.value, active: true, revokedAt: null });
                      await audit(user, off ? 'user.revoke' : 'user.role', u.id, off ? {} : { role: e.target.value });
                      toast(off ? 'Accesso revocato' : 'Ruolo aggiornato');
                    } catch (err) {
                      toast(u.id === user.uid ? 'Non puoi cambiare il tuo ruolo: lo fa un altro amministratore.' : errorText(err), 'error');
                    }
                  }}
                  options={[...Object.entries(ROLES).map(([v, l]) => ({ value: v, label: l })), { value: OFF, label: 'Accesso revocato' }]} />
                {['player', 'readonly'].includes(u.role) && (
                  <Select value={u.playerId || ''} style={{ minHeight: 44, width: 'auto' }}
                    onChange={(e) => updateDocument('users', u.id, { playerId: e.target.value })}>
                    <option value="">Collega a…</option>
                    {players.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
                  </Select>
                )}
              </div>
            </div>
          ))}
        </div>
        <Alert level="info">
          <strong>Giocatore</strong> e <strong>Sola lettura</strong>: home con la prossima partita e la convocazione, calendario, squadra, campionato, cassa e, per chi ha una scheda in rosa, i propri numeri. Nessuna pagina di gestione.<br />
          <strong>Direttore sportivo</strong>: vede rosa, partite, convocazioni, statistiche, avversari, quote e multe, senza modificare nulla.<br />
          <strong>Dirigente accompagnatore</strong>: gestisce calendario, rosa, documenti, quote e multe; prepara e invia le convocazioni.<br />
          <strong>Preparatore portieri</strong>: presenze, bozze di convocazione e scheda avversari.<br />
          <strong>Preparatore atletico</strong>: solo allenamenti e carico (RPE).<br />
          <strong>Vice allenatore</strong>: presenze, bozze di convocazione, formazione e scheda gara.<br />
          <strong>Allenatore</strong>: come il vice; in più infortuni e, con l'amministratore, l'unico che può superare gli avvisi della convocazione.<br />
          <strong>Amministratore</strong>: tutto, comprese impostazioni, utenti e ruoli.<br />
          I giocatori vanno collegati alla scheda della rosa per vedere i propri dati.
        </Alert>
      </Card>

      <Button variant="ghost" onClick={() => setForm(DEFAULT_CLUB)}>Ripristina valori predefiniti</Button>
    </>
  );
}

/** Tema chiaro o scuro: prima era un pulsante nella testata di ogni pagina. */
function Aspetto() {
  const { theme, toggleTheme } = useOutletContext() || {};
  if (!toggleTheme) return null;
  const Scelta = ({ value, icon, label }) => (
    <button type="button" className={`ps-seg__b ${theme === value ? 'ps-seg__b--on' : ''}`} aria-pressed={theme === value}
      onClick={() => { if (theme !== value) toggleTheme(); }}><Icon name={icon} size={18} inline /> {label}</button>
  );
  return (
    <Card title="Aspetto">
      <div className="ps-seg" style={{ marginBottom: 0 }}>
        <Scelta value="light" icon="sun" label="Chiaro" />
        <Scelta value="dark" icon="moon" label="Scuro" />
      </div>
    </Card>
  );
}

/** Importazioni, Registro e Diagnostica: si usano poche volte l'anno. */
function ToolsCard({ role }) {
  const navigate = useNav();
  const tools = TOOLS.filter((t) => canDo(role, t.perm));
  // Nel menu classico gli strumenti sono già voci del menu.
  if (!tools.length || isClassicUx(role)) return null;
  return (
    <Card title="Strumenti">
      <div className="plist">
        {tools.map((t) => (
          <button key={t.to} className="prow" onClick={() => navigate(t.to)} style={{ width: '100%', textAlign: 'left' }}>
            <Icon name={t.icon} />
            <span className="prow__body">
              <span className="prow__name">{t.label}</span>
              <span className="prow__meta"><span>{t.hint}</span></span>
            </span>
            <Icon name="dx" size={20} />
          </button>
        ))}
      </div>
    </Card>
  );
}

/** Il giocatore con lo stesso nome (in qualunque ordine) di chi si è registrato. Solo un suggerimento. */
const sameName = (name, players) => {
  const key = (v) => normName(v || '').split(' ').sort().join(' ');
  const k = key(name);
  return (k && players.find((p) => p.active !== false && key(p.fullName) === k)?.id) || '';
};

/**
 * Chi si è registrato e aspetta. Per ognuno si sceglie il ruolo e, se serve,
 * il giocatore, poi si abilita. Prima il menu partiva già su «Giocatore»:
 * sceglierlo non cambiava nulla e restava solo «Abilita tutti».
 */
function PendingUsers({ pending, players, onApprove }) {
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(null);
  const active = players.filter((p) => p.active !== false).sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'it'));
  const pickOf = (u) => ({ role: '', playerId: sameName(u.name, players), ...picks[u.id] });
  const set = (id, patch) => setPicks((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const run = async (list, role, playerId) => { setBusy(true); await onApprove(list, role, playerId); setBusy(false); };

  return (
    <Card title={`In attesa di approvazione (${pending.length})`}>
      <p>Chi si registra non vede nulla finché non lo abiliti. L'email non è verificata: abilita solo chi conosci.</p>
      <div className="plist" style={{ marginBottom: 12 }}>
        {pending.map((u) => {
          const pick = pickOf(u);
          const linkable = ['player', 'readonly'].includes(pick.role);
          return (
            <div key={u.id} className="prow" style={{ flexWrap: 'wrap' }}>
              <span className="prow__body">
                <span className="prow__name">{u.name || u.email}</span>
                <span className="prow__meta"><span>{u.email}</span></span>
              </span>
              <div className="btnrow" style={{ gap: 6 }}>
                <Select aria-label={`Ruolo di ${u.name || u.email}`} value={pick.role} style={{ minHeight: 44, width: 'auto' }}
                  onChange={(e) => set(u.id, { role: e.target.value })}>
                  <option value="">Scegli ruolo…</option>
                  {Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
                {linkable && (
                  <Select aria-label={`Giocatore collegato a ${u.name || u.email}`} value={pick.playerId} style={{ minHeight: 44, width: 'auto' }}
                    onChange={(e) => set(u.id, { playerId: e.target.value })}>
                    <option value="">Nessun giocatore</option>
                    {active.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
                  </Select>
                )}
                <Button size="sm" disabled={!pick.role || busy} onClick={() => run([u], pick.role, linkable ? pick.playerId : '')}>Abilita</Button>
              </div>
              {pick.role === 'player' && !pick.playerId && <small style={{ flexBasis: '100%', color: 'var(--muted)' }}>Senza un giocatore collegato non vedrà convocazioni e statistiche sue.</small>}
            </div>
          );
        })}
      </div>
      {pending.length > 1 && (
        <div className="btnrow">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAll('readonly')}>Abilita tutti in sola lettura</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAll('player')}>Abilita tutti come giocatori</Button>
        </div>
      )}
      {all && (
        <ConfirmDialog title={`Abilitare ${pending.length} persone come ${ROLES[all]}?`} confirmLabel="Li conosco tutti: abilita"
          message={`Avranno accesso: ${pending.map((u) => `${u.name || 'senza nome'} (${u.email})`).join(', ')}. ${all === 'player' ? 'Andranno poi collegati uno per uno alla loro scheda.' : ''}`}
          onConfirm={() => run(pending, all, '')} onClose={() => setAll(null)} />
      )}
    </Card>
  );
}
