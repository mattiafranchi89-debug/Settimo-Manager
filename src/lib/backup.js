// Backup in CSV (Impostazioni → Backup dei dati): un file per raccolta.
// Funzioni pure, provate fuori dal browser.

import { fmtDateTime } from './format';

/**
 * Raccolte da salvare: tutto quello che serve per ripartire, compresi i dati
 * inseriti a mano fuori da rosa e calendario (carico sRPE, schede avversari,
 * allegati delle gare, configurazione della società). Restano fuori i voti
 * segreti, le iscrizioni alle notifiche, i contatori di utilizzo e il registro.
 */
export const BACKUP_COLLECTIONS = [
  'players', 'events', 'callups', 'attendance', 'matchStats', 'lineups', 'trainingLoad',
  'scouting', 'matchFiles', 'payments', 'fines', 'documents', 'users', 'config'
];

/**
 * Archivi riservati dentro altri documenti, da salvare con la stessa copia:
 * infortuni, numeri di documento e contatti dei giocatori, storico delle
 * convocazioni con le motivazioni. Nel file l'id è «genitore/documento».
 */
export const BACKUP_SUBCOLLECTIONS = [['players', 'medical'], ['players', 'riservato'], ['callups', 'versions']];

/** Data vera: Timestamp di Firestore o Date. Numeri e testi non lo sono mai. */
const isTime = (v) => v instanceof Date || (!!v && typeof v === 'object' && typeof v.toDate === 'function');
const timeOf = (v) => {
  const d = v instanceof Date ? v : v.toDate();
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
};

/** Dentro oggetti e liste le date diventano testo ISO, così il JSON resta leggibile. */
function plain(v) {
  if (isTime(v)) return timeOf(v)?.toISOString() ?? null;
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/**
 * Il valore di una cella. Diventano data solo le date vere: numeri, sì/no e
 * testi restano come sono, oggetti e liste vanno in JSON. Prima tutto passava
 * da `new Date(…)`: importi, numeri di maglia, minuti e ogni «true» uscivano
 * come 01/01/1970, un indirizzo come «Via dello Sport 1» come 01/01/2001.
 */
export function backupCell(v) {
  if (v == null) return '';
  if (isTime(v)) { const d = timeOf(v); return d ? fmtDateTime(d) : ''; }
  if (typeof v === 'object') return JSON.stringify(plain(v));
  return v;
}

/**
 * Le righe di una raccolta, da `[{ id, data }]`: l'id del documento nella
 * prima colonna, poi un campo per colonna (unione dei campi di tutti).
 */
export function backupRows(docs = []) {
  const rows = docs.map(({ id, data }) => {
    const out = { id };
    Object.entries(data || {}).forEach(([k, v]) => { out[k === 'id' ? 'id_campo' : k] = backupCell(v); });
    return out;
  });
  return { headers: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows };
}
