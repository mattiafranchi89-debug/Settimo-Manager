// Operazioni sugli eventi della scheda gara. Funzioni pure, nel formato di
// sempre: { id, type, minute, playerId, playerInId?, cause?, og?, source? }.

export const nuovoId = () => Math.random().toString(36).slice(2);

/** Un evento nuovo. Senza minuto vale come fine gara (vedi matchTotals). */
export const nuovoEvento = (type, dati = {}) => ({ type, minute: null, playerId: null, playerInId: null, ...dati, id: nuovoId() });

/**
 * I gol subiti sono tanti quanti ne dice il risultato: si contano da soli,
 * minuto e causa si aggiungono dopo se servono. Se il risultato cala si
 * tolgono solo quelli «vuoti»: uno con minuto o causa l'ha scritto qualcuno.
 */
export function pareggiaSubiti(events, quanti) {
  if (quanti == null) return events;
  let diff = quanti - events.filter((e) => e.type === 'gol_subito').length;
  if (!diff) return events;
  if (diff > 0) return [...events, ...Array.from({ length: diff }, () => nuovoEvento('gol_subito'))];
  return events.filter((e) => {
    if (diff < 0 && e.type === 'gol_subito' && e.minute == null && !e.cause) { diff += 1; return false; }
    return true;
  });
}

/** Il gol e il suo assist sono due eventi vicini, con lo stesso minuto. */
export function assistDi(events, id) {
  const i = events.findIndex((e) => e.id === id);
  const gol = events[i];
  const dopo = events[i + 1];
  return gol?.type === 'gol' && dopo?.type === 'assist' && (dopo.minute ?? null) === (gol.minute ?? null) ? dopo : null;
}

/**
 * Corregge un evento (minuto, causa). Uno arrivato dal referto, una volta
 * completato a mano, non è più «del referto»: rileggendo il referto resta.
 * Il minuto di un gol vale anche per il suo assist.
 */
export function correggi(events, id, patch) {
  const assist = 'minute' in patch ? assistDi(events, id) : null;
  return events.map((e) => {
    if (e.id !== id && e !== assist) return e;
    const { source, ...resto } = { ...e, ...(e === assist ? { minute: patch.minute } : patch) };
    return Object.fromEntries(Object.entries(resto).filter(([, x]) => x !== null && x !== undefined && x !== ''));
  });
}

/** Toglie un evento (e l'assist, se è un gol): `tolti` serve a «Annulla» per rimetterli al loro posto. */
export function togli(events, id) {
  const assist = assistDi(events, id);
  const tolti = events.map((e, i) => [i, e]).filter(([, e]) => e.id === id || e === assist);
  return { resto: events.filter((e) => !tolti.some(([, x]) => x === e)), tolti };
}
export function rimetti(events, tolti) {
  const out = [...events];
  tolti.forEach(([i, e]) => out.splice(Math.min(i, out.length), 0, e));
  return out;
}

/** Chi è uscito, chi è entrato, chi è stato espulso (rosso, o due gialli). */
export function movimenti(events) {
  const cambi = events.filter((e) => e.type === 'sostituzione');
  const gialli = {};
  events.filter((e) => e.type === 'gialla').forEach((e) => { gialli[e.playerId] = (gialli[e.playerId] || 0) + 1; });
  return {
    cambi,
    gialli,
    usciti: new Set(cambi.map((e) => e.playerId)),
    entrati: new Set(cambi.map((e) => e.playerInId).filter(Boolean)),
    espulsi: new Set([...events.filter((e) => e.type === 'rossa').map((e) => e.playerId), ...Object.keys(gialli).filter((id) => gialli[id] > 1)])
  };
}
