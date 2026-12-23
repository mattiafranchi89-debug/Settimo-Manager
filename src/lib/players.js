import { doc, getDoc, setDoc, collection, getDocs, query, where, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { toDate } from './format';

/**
 * The identity document number lives in players/{id}/riservato/documento,
 * not in the player record, because the whole squad can read the roster.
 */
export const docRef = (playerId) => doc(db, 'players', playerId, 'riservato', 'documento');

/**
 * Elimina il giocatore insieme al suo numero di documento. Firestore non
 * cancella le sotto-raccolte con il documento: il numero restava nel database
 * senza che nessuno potesse più vederlo o toglierlo. Le due cancellazioni
 * vanno insieme, o nessuna delle due.
 */
export async function deletePlayer(playerId) {
  const batch = writeBatch(db);
  batch.delete(docRef(playerId));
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
