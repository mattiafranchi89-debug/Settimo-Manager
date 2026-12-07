// Cambio stagione (Impostazioni → Cambio stagione): cosa passa dalla stagione
// che chiude a quella nuova. Funzioni pure, provate fuori dal browser.

import { playerInsight } from './insights';

/** «2026/2027» → «2026-2027»: la chiave dello storico nella scheda del giocatore. */
export const seasonKey = (season = '') => String(season).replace('/', '-');

/**
 * Le modifiche alla scheda di un giocatore al cambio stagione (null se non
 * c'è niente da cambiare). `cfg` è la configurazione della società (soglie
 * delle ammonizioni), `day` il giorno del cambio (YYYY-MM-DD).
 *
 * - I numeri della stagione che chiude vanno nello storico, una volta sola:
 *   ripetendo il cambio dopo un errore non si sovrascrivono con gli zeri.
 * - Le squalifiche non ancora scontate restano, con il solo residuo: il Codice
 *   di Giustizia Sportiva le fa scontare nella stagione successiva. Valgono sia
 *   quelle dei comunicati sia quelle automatiche (espulsione o soglia di
 *   ammonizioni all'ultima gara). Le diffide invece ripartono da zero.
 * - Le squalifiche già scontate restano nell'elenco come scontate: senza, il
 *   comunicato che le aveva date tornerebbe a proporle in Bacheca.
 * Da qui in avanti contano le gare ufficiali giocate dopo `day`.
 */
export function rolloverPatch(player, cfg, fromSeason, day) {
  const patch = {};
  const key = seasonKey(fromSeason);
  if (!player?.seasonHistory?.[key]) patch[`seasonHistory.${key}`] = player?.stats || {};

  const stats = player?.stats || {};
  const before = player?.suspensions || [];
  const after = before.map((s) => {
    // Già sistemata da un cambio precedente (o da questo, ripetuto).
    if (s.served || s.carriedFrom === fromSeason) return s;
    const played = (stats.compDates?.[s.comp] || []).filter((d) => d > (s.fromDate || '')).length;
    const left = (Number(s.games) || 1) - played;
    return left > 0
      ? { ...s, games: left, fromDate: day, carriedFrom: fromSeason, note: `${s.note || 'comunicato'} (residuo della stagione ${fromSeason})` }
      : { ...s, served: true, carriedFrom: fromSeason };
  });

  const insight = playerInsight(player || {}, cfg);
  insight.autoSuspendedIn.forEach((comp) => {
    const source = `auto:${fromSeason}:${comp}`;
    if (after.some((s) => s.source === source)) return;
    const why = (comp === 'coppa' ? insight.cup : insight.league).pending?.why || 'squalifica automatica';
    after.push({
      comp, games: 1, fromDate: day, source, carriedFrom: fromSeason,
      note: `${why} nella stagione ${fromSeason}`, at: `${day}T00:00:00`
    });
  });

  if (JSON.stringify(after) !== JSON.stringify(before)) patch.suspensions = after;
  return Object.keys(patch).length ? patch : null;
}
