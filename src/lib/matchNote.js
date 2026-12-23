// Le note tecniche di una gara: quella dopo la partita (scheda gara) e quella
// scritta con il risultato. Stanno in matchFiles, che leggono staff e direttore
// sportivo: sulla scheda gara e sull'evento le leggeva ogni account attivo.

import { doc, getDoc, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { setDocument, updateDocument } from './db';

export const noteId = (eventId) => `${eventId}_nota`;
/** Fra gli allegati di una gara, la nota non è un file. */
export const isNote = (d) => d?.kind === 'note' || /_nota$/.test(d?.id || '');

/** Scrive solo i campi passati: `text` (dopo la partita) o `resultText` (con il risultato). */
export const saveNote = (eventId, fields, user) =>
  setDocument('matchFiles', noteId(eventId), { eventId, slot: 'nota', kind: 'note', ...fields, by: user?.name || '', byId: user?.uid || null, at: serverTimestamp() });

/** La nota scritta con il risultato; per le gare salvate prima, quella rimasta sull'evento. */
export async function readResultNote(match) {
  try {
    const snap = await getDoc(doc(db, 'matchFiles', noteId(match.id)));
    return (snap.exists() ? snap.data().resultText : undefined) ?? match.resultNotes ?? '';
  } catch {
    return match.resultNotes || '';
  }
}

/** Risultato sull'evento (lo leggono tutti) e nota a parte, solo se è cambiata. */
export async function saveResult(match, { scoreHome, scoreAway, note }, user) {
  await updateDocument('events', match.id, {
    scoreHome, scoreAway, updatedAt: serverTimestamp(), ...(match.resultNotes != null ? { resultNotes: deleteField() } : {})
  });
  if (note !== undefined || match.resultNotes) await saveNote(match.id, { resultText: note ?? match.resultNotes }, user);
}
