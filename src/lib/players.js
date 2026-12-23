import { doc, getDoc, setDoc, collection, getDocs, query, where, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { toDate } from './format';

/**
 * The identity document number lives in players/{id}/riservato/documento,
 * not in the player record, because the whole squad can read the roster.
 */
export const docRef = (playerId) => doc(db, 'players', playerId, 'riservato', 'documento');

/** Gli archivi riservati di un giocatore: documento, contatti, infortuni. */
export const reservedRefs = (playerId) => [
  docRef(playerId),
  doc(db, 'players', playerId, 'riservato', 'contatti'),
  doc(db, 'players', playerId, 'medical', 'infortuni')
];

/**
 * Elimina il giocatore insieme ai suoi dati riservati. Firestore non cancella
 * le sotto-raccolte con il documento: resterebbero nel database senza che
 * nessuno possa più vederli o toglierli. Tutto insieme, o niente.
 */
export async function deletePlayer(playerId) {
  const batch = writeBatch(db);
  reservedRefs(playerId).forEach((r) => batch.delete(r));
  batch.delete(doc(db, 'players', playerId));
  await batch.commit();
}

export async function readDocumentNumber(playerId) {
  try {
    const snap = await getDoc(docRef(playerId));
    return snap.exists() ? snap.data().numeroDocumento || '' : '';
  } catch {
    return null; // not authorised
  }
}

/** Scadenza del certificato medico più recente fra i documenti del giocatore (null se non c'è). */
export async function readCertificateExpiry(playerId) {
  try {
    const snap = await getDocs(query(collection(db, 'documents'), where('playerId', '==', playerId)));
    return snap.docs.map((d) => d.data()).filter((d) => /certificat/i.test(d.title || '') && d.expiresAt)
      .map((d) => toDate(d.expiresAt)).sort((a, b) => b - a)[0] || null;
  } catch {
    return null; // non autorizzato o senza rete
  }
}

export async function saveDocumentNumber(playerId, numeroDocumento, uid) {
  if (numeroDocumento == null) return;
  await setDoc(docRef(playerId), {
    numeroDocumento: String(numeroDocumento).trim(), updatedBy: uid, updatedAt: serverTimestamp()
  }, { merge: true });
}

/** Bulk read for the match sheet — one read per player, only for staff. */
export async function readDocumentNumbers(playerIds) {
  const out = {};
  await Promise.all(playerIds.map(async (id) => { out[id] = (await readDocumentNumber(id)) || ''; }));
  return out;
}
