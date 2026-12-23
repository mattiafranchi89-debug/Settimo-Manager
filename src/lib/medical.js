// Infortuni. Il tipo, le date e le note sono dati di salute: stanno in
// players/{id}/medical/infortuni, che leggono solo amministratore e
// allenatore. Sulla scheda del giocatore, che legge ogni account attivo,
// restano solo «infortunato» e il rientro previsto.

import { useEffect, useState } from 'react';
import { doc, getDoc, writeBatch, arrayUnion, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { toDate } from './format';
import { notifyEvent } from './notify';

export const medicalRef = (playerId) => doc(db, 'players', playerId, 'medical', 'infortuni');

/** Quello che possono vedere tutti di un infortunio. */
export const publicInjury = (injury) => ({ active: !!injury?.active, expectedReturn: (injury?.active && injury.expectedReturn) || null });

/** La scheda contiene ancora i dettagli (salvata prima dello spostamento)? */
export const hasOpenDetails = (p) => !!(p?.injuryHistory || Object.keys(p?.injury || {}).some((k) => !['active', 'expectedReturn'].includes(k)));

/** Dettagli da una scheda non ancora spostata: { current, history }. */
const fromPlayer = (p) => ({ current: p?.injury?.active ? p.injury : null, history: p?.injuryHistory || [] });

/** { current, history } del giocatore; null se non si può leggere (ruolo non autorizzato o senza rete). */
export async function readMedical(player) {
  try {
    const snap = await getDoc(medicalRef(player.id));
    if (!snap.exists()) return fromPlayer(player);
    const d = snap.data();
    // Una scheda salvata da una versione vecchia dell'app può avere dettagli più recenti.
    return hasOpenDetails(player) && player.injury?.type ? { current: fromPlayer(player).current, history: [...(d.history || []), ...(player.injuryHistory || [])] }
      : { current: d.current || null, history: d.history || [] };
  } catch {
    return null;
  }
}

/**
 * I dettagli di più giocatori: { id: { current, history } }. Ogni infortunio
 * salvato aggiorna anche la scheda, che è in ascolto: quando cambia si rilegge,
 * altrimenti una pagina lasciata aperta terrebbe i dettagli di prima.
 */
export function useMedical(players, enabled) {
  const [map, setMap] = useState({});
  const key = enabled ? players.map((p) => `${p.id}:${toDate(p.updatedAt)?.getTime() || 0}`).join('|') : '';
  useEffect(() => {
    if (!key) { setMap({}); return undefined; }
    let alive = true;
    Promise.all(players.map(async (p) => [p.id, await readMedical(p)]))
      .then((rows) => { if (alive) setMap(Object.fromEntries(rows.filter(([, m]) => m))); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return map;
}

/** I giocatori con i dettagli al loro posto di prima, per i calcoli dello staff autorizzato. */
export const withMedical = (players, map) => players.map((p) => (map[p.id]
  ? { ...p, injury: { ...p.injury, ...((p.injury?.active && map[p.id].current) || {}) }, injuryHistory: map[p.id].history }
  : p));

/** Le due scritture insieme: dettagli nell'archivio riservato, scheda ripulita. */
async function save(player, details, injury, uid) {
  const batch = writeBatch(db);
  batch.set(medicalRef(player.id), { ...details, updatedBy: uid, updatedAt: serverTimestamp() }, { merge: true });
  batch.update(doc(db, 'players', player.id), {
    injury: publicInjury(injury),
    ...(player.injuryHistory ? { injuryHistory: deleteField() } : {}),
    updatedAt: serverTimestamp()
  });
  await batch.commit();
  notifyEvent('players', player.id, { fullName: player.fullName });
}

/** Le voci di storico rimaste sulla scheda si portano nell'archivio con il primo salvataggio. */
const carried = (player) => player.injuryHistory || [];

export const openInjury = (player, { type, date, expectedReturn, note }, uid) =>
  save(player, { current: { type, date, expectedReturn, note: note || '' }, ...(carried(player).length ? { history: arrayUnion(...carried(player)) } : {}) },
    { active: true, expectedReturn }, uid);

/** Rientro: l'infortunio passa nello storico con i giorni di stop. Restituisce i giorni. */
export async function closeInjury(player, current, uid) {
  const since = toDate(current?.date);
  const days = since ? Math.max(1, Math.round((Date.now() - since.getTime()) / 86400000)) : null;
  const entry = { type: '', note: '', ...current, closedAt: new Date(), daysOut: days };
  await save(player, { current: null, history: arrayUnion(...carried(player), entry) }, { active: false }, uid);
  return days;
}
