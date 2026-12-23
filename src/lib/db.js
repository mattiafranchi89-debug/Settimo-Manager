import { useEffect, useMemo, useState } from 'react';
import {
  collection, doc, onSnapshot, query, where, orderBy, limit as fbLimit,
  setDoc, updateDoc, addDoc, deleteDoc, getDoc, getDocs, serverTimestamp, increment
} from 'firebase/firestore';
import { db } from './firebase';
import { notifyWrite } from './notify';
import { useAuth } from './auth';
import { can } from './permissions';
import { LIVE_STATUSES } from './callup';

export { where, orderBy, fbLimit as limit, serverTimestamp, increment, getDoc, getDocs, doc, collection };

/**
 * Stable identity for a set of query constraints.
 * Constraint objects are recreated on every render, so the effect keys off
 * their values instead of their reference.
 */
function constraintKey(constraints) {
  try {
    return constraints
      .map((c) => Object.entries(c).map(([k, v]) => `${k}:${v instanceof Date ? v.getTime() : String(v)}`).join('|'))
      .join('&');
  } catch {
    return constraints.map((c) => c?.type || '?').join('&');
  }
}

/**
 * Live collection subscription. `constraints` must be memoised by the caller.
 * `ready`: i dati sono già quelli di questa ricerca (`loading` torna falso anche
 * quando la ricerca non è partita). Con `metadata` si sa anche se vengono dalla
 * memoria del telefono (`fromCache`), cioè se il server non li ha ancora confermati.
 */
export function useCollection(path, constraints = [], enabled = true, { metadata = false } = {}) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [readyKey, setReadyKey] = useState(null);
  const [fromCache, setFromCache] = useState(true);
  const key = path + '::' + constraintKey(constraints);

  useEffect(() => {
    if (!enabled || !path) { setLoading(false); return; }
    setLoading(true);
    const q = constraints.length ? query(collection(db, path), ...constraints) : collection(db, path);
    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: metadata },
      (snap) => {
        setData(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
        setError(null);
        setReadyKey(key);
        setFromCache(snap.metadata.fromCache);
      },
      (err) => { setError(err); setLoading(false); setReadyKey(key); setFromCache(false); }
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, enabled]);

  return { data, loading, error, ready: enabled && readyKey === key, fromCache };
}

/** Un documento solo. `ready`: si sa già se questo documento c'è e cosa contiene. */
export function useDoc(path, id, enabled = true) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [readyId, setReadyId] = useState(null);
  useEffect(() => {
    if (!enabled || !path || !id) { setLoading(false); setData(null); return; }
    const unsub = onSnapshot(doc(db, path, id), (snap) => {
      setData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
      setLoading(false);
      setReadyId(id);
    }, () => { setLoading(false); setReadyId(id); });
    return unsub;
  }, [path, id, enabled]);
  return { data, loading, ready: enabled && !!id && readyId === id };
}

// Chi può leggere config/club secondo firestore.rules (isStaff() o isTrainer()).
const CONFIG_READERS = ['admin', 'head_coach', 'assistant_coach', 'gk_coach', 'team_manager', 'athletic_trainer'];

/**
 * Le impostazioni che servono anche a chi non legge config/club (giocatori,
 * sola lettura, direttore sportivo): l'amministratore le copia in
 * config/branding, che è pubblico. Mai numeri di telefono né link del gruppo.
 */
export const PUBLIC_SETTINGS = ['clubName', 'teamName', 'season', 'logoUrl', 'cassaScopo', 'cassaClassifica', 'mvpEnabled', 'tuttocampoId',
  // Le soglie delle ammonizioni: senza, diffide e squalifiche nel profilo del
  // giocatore seguivano i valori predefiniti anche se lo staff ne aveva altri.
  'cardThresholds', 'cupCardsPerSuspension'];
export const publicSettings = (club = {}) =>
  Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, club[k] ?? DEFAULT_CLUB[k] ?? null]));

/**
 * Lo staff legge la configurazione completa; gli altri solo config/branding,
 * con nome, logo e le impostazioni pubbliche. Prima tutti aprivano
 * config/club: le regole la negano ai giocatori, che vedevano così i valori
 * predefiniti (classifica della cassa e voto MVP anche se disattivati).
 */
export function useClub() {
  const user = useAuth()?.user;
  const full = !!user && user.active !== false && CONFIG_READERS.includes(user.role);
  const { data, loading } = useDoc('config', 'club', full);
  const { data: branding, loading: brandingLoading } = useDoc('config', 'branding');
  const club = useMemo(
    () => ({ ...DEFAULT_CLUB, ...(branding || {}), ...(data || {}) }),
    [data, branding]
  );

  // L'amministratore tiene allineata la copia pubblica: una scrittura sola,
  // quando cambia qualcosa (anche per le impostazioni salvate prima di questa versione).
  const isAdmin = user?.role === 'admin' && full;
  useEffect(() => {
    if (!isAdmin || !data || brandingLoading) return;
    const pub = publicSettings(club);
    // Confronto sui valori: le soglie sono un elenco, e due elenchi uguali non sono «===».
    if (PUBLIC_SETTINGS.some((k) => JSON.stringify((branding || {})[k]) !== JSON.stringify(pub[k]))) {
      setDocument('config', 'branding', pub).catch(() => { /* riprova alla prossima apertura */ });
    }
  }, [isAdmin, data, branding, brandingLoading, club]);

  // Ricordati per la schermata di apertura, che parte prima di Firestore.
  useEffect(() => {
    try {
      if (club.logoUrl) localStorage.setItem('sm-logo', club.logoUrl);
      if (club.clubName) localStorage.setItem('sm-club', club.clubName);
    } catch { /* spazio esaurito: non è un problema */ }
  }, [club.logoUrl, club.clubName]);

  return { club, loading };
}

/** Public subset of the club identity, readable without login. */
export function useBranding() {
  const { data } = useDoc('config', 'branding');
  useEffect(() => {
    try {
      if (data?.logoUrl) localStorage.setItem('sm-logo', data.logoUrl);
      if (data?.clubName) localStorage.setItem('sm-club', data.clubName);
    } catch { /* ignorabile */ }
  }, [data?.logoUrl, data?.clubName]);

  return {
    clubName: data?.clubName || DEFAULT_CLUB.clubName,
    season: data?.season || DEFAULT_CLUB.season,
    logoUrl: data?.logoUrl || DEFAULT_CLUB.logoUrl
  };
}

export const DEFAULT_CLUB = {
  clubName: 'Settimo Milanese',
  teamName: 'Prima Squadra',
  season: '2026/2027',
  logoUrl: '/logo.png',
  colors: { primary: '#D40000', primaryDark: '#A80000' },
  homeStadium: 'Centro Sportivo Comunale, Settimo Milanese',
  maxCallup: 20,
  // Campionato: squalifica alla 5ª, 9ª, 12ª, 14ª ammonizione, poi a ogni ammonizione.
  cardThresholds: [5, 9, 12, 14, 15],
  // Coppa Lombardia: soglia propria, i cartellini non si sommano al campionato.
  cupCardsPerSuspension: 2,
  distintaPhone: '',
  distintaNome: '',
  convocazioneNome: '',
  convocazionePhone: '',
  cassaScopo: 'Cena di fine stagione',
  cassaClassifica: true,
  mvpEnabled: true,
  // Il link del gruppo è riservato: sta solo in config/club (Impostazioni).
  // Scritto qui finiva nel codice pubblico del sito, leggibile senza accesso.
  groupLink: '',
  closingLine: 'Forza Settimo! 🔴⚪',
  defaultModule: '4-3-1-2',
  tuttocampoId: 'bc1d2cc7-2af1-4ed3-bf50-b4c12bf0afaa',
  competitions: ['Prima Categoria', 'Coppa Lombardia', 'Amichevole'],
  trainingLocations: ['Campo comunale — sintetico', 'Campo comunale — erba'],
  trainingDays: [2, 3, 5], // martedì, mercoledì, venerdì
  trainingTime: '19:15',
  staff: { head_coach: 'Mattia Franchi', assistant_coach: '', team_manager: '', athletic_trainer: '', gk_coach: '' }
};

// Ogni salvataggio riuscito avvisa lo staff con una notifica push (vedi notify.js).
// `opts` di Firestore: di norma fusione; con { mergeFields } i campi elencati
// si sostituiscono per intero (una mappa non trattiene le chiavi vecchie).
export const setDocument = (path, id, data, opts = { merge: true }) =>
  setDoc(doc(db, path, id), data, opts).then((r) => { notifyWrite('set', path, id, data); return r; });
/**
 * Riscrive per intero i campi passati (mappe comprese) e lascia stare gli
 * altri del documento. Un campo undefined si salta: nella maschera dei campi
 * farebbe fallire il salvataggio.
 */
export const replaceFields = (path, id, data) =>
  setDocument(path, id, data, { mergeFields: Object.keys(data).filter((k) => data[k] !== undefined) });
export const updateDocument = (path, id, data) =>
  updateDoc(doc(db, path, id), data).then((r) => { notifyWrite('update', path, id, data); return r; });
export const addDocument = (path, data) =>
  addDoc(collection(db, path), data).then((r) => { notifyWrite('add', path, r.id, data); return r; });
/** Un codice nuovo per un documento, deciso prima di salvarlo: ripetere il salvataggio non ne crea un altro. */
export const newId = (path) => doc(collection(db, path)).id;
/** Crea il documento con quel codice. Due tocchi, o un secondo tentativo senza rete, riscrivono lo stesso. */
export const createDocument = (path, id, data) =>
  setDoc(doc(db, path, id), data).then((r) => { notifyWrite('add', path, id, data); return r; });
export const removeDocument = (path, id) =>
  deleteDoc(doc(db, path, id)).then((r) => { notifyWrite('remove', path, id, null); return r; });

/**
 * Il filtro sulle convocazioni per chi non le prepara (giocatori, sola lettura,
 * direttore sportivo): solo quelle inviate. Le regole negano le bozze, e senza
 * il filtro negherebbero l'intera ricerca.
 */
export const visibleCallups = (role) => (can(role, 'callup.draft') ? [] : [where('status', 'in', LIVE_STATUSES)]);

/** Append-only audit trail. Used for overrides, publications and deletions. */
export async function audit(user, action, target, details = {}) {
  try {
    await addDoc(collection(db, 'auditLogs'), {
      action, target, details,
      userId: user?.uid || null,
      userName: user?.name || user?.email || 'sconosciuto',
      role: user?.role || null,
      at: serverTimestamp()
    });
  } catch (e) {
    console.warn('audit log non scritto', e);
  }
}

/** Cryptographically strong token for public confirmation links. */
export function randomToken(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}
