// «Schermate da Tuttocampo»: le immagini vanno al worker (/api/tuttocampo),
// che le legge con Claude; qui la risposta diventa classifica, risultati e
// statistiche nello stesso formato della scheda avversario.

import { auth } from './firebase';
import { compressImage } from './referto';
import { teamSimilarity, isoDay } from './scouting';

export const MAX_SHOTS = 8;

export async function readTuttocampoShots(files, team) {
  // Lato lungo fino a 2400 px: una schermata del telefono resta leggibile per intero.
  const images = await Promise.all(files.slice(0, MAX_SHOTS).map(async (f) => ({ data: await compressImage(f, 2400), mediaType: 'image/jpeg' })));
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/tuttocampo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ team, images })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (out.error === 'ai_not_configured') throw new Error('Lettura automatica non attiva: manca la chiave ANTHROPIC_API_KEY in Cloudflare.');
    if (out.error === 'forbidden') throw new Error('Solo lo staff può leggere le schermate.');
    throw new Error(out.message || out.error || `errore ${res.status}`);
  }
  return out.data;
}

const n = (v) => (Number.isFinite(v) ? v : null);
// Gol per fascia: sei interi non negativi, altrimenti niente (una lettura a metà non serve).
const six = (a) => (Array.isArray(a) && a.length === 6 && a.every((x) => Number.isInteger(x) && x >= 0) ? a : null);
/** { for, against } quando almeno una delle due serie c'è; i numeri mancanti restano null. */
const pair = (f, a) => {
  const ok = (x) => Array.isArray(x) && x.some((v) => Number.isFinite(v));
  return ok(f) || ok(a) ? { for: ok(f) ? f.map(n) : null, against: ok(a) ? a.map(n) : null } : null;
};

/**
 * Dalla risposta del worker ai campi della scheda. I risultati si tengono solo
 * se una delle due squadre è davvero quella analizzata, e mai nel futuro.
 */
/**
 * Data di una partita già giocata. Tuttocampo scrive molte date senza anno
 * («dom 13 dicembre»): a gennaio la lettura può dare l'anno in corso, cioè una
 * data di mesi avanti, e la partita veniva scartata come «futura» senza dirlo.
 * Oltre 30 giorni dopo oggi, se l'anno prima la riporta nel passato, vale quella.
 */
export function playedDate(date, today) {
  if (!date || !today || date <= today) return date;
  const ahead = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  const prev = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  return ahead > 30 && prev <= today ? prev : date;
}

export function shotsToScout(data = {}, team = '', ref = new Date()) {
  const c = data.classifica;
  const standing = c && (c.posizione != null || c.punti != null) ? {
    pos: n(c.posizione), of: n(c.squadre_nel_girone), pts: n(c.punti), g: n(c.giocate),
    v: n(c.vinte), n: n(c.pareggiate), p: n(c.perse), gf: n(c.gol_fatti), gs: n(c.gol_subiti)
  } : null;

  const today = isoDay(ref);
  const results = (data.risultati || []).flatMap((r) => {
    if (r.gol_casa == null || r.gol_ospite == null) return [];
    const sh = teamSimilarity(team, r.casa || ''), sa = teamSimilarity(team, r.ospite || '');
    if (Math.max(sh, sa) < 0.5) return [];
    const date = playedDate(/^\d{4}-\d{2}-\d{2}$/.test(r.data || '') ? r.data : '', today);
    if (date && date > today) return [];
    const home = sh >= sa;
    return [{
      date, home, against: (home ? r.ospite : r.casa).trim(),
      gf: home ? r.gol_casa : r.gol_ospite, gs: home ? r.gol_ospite : r.gol_casa,
      competition: '', ...(r.giornata != null ? { round: r.giornata } : {})
    }];
  });

  const s = data.statistiche;
  const stats = s ? {
    ptsHome: n(s.punti_casa), ptsAway: n(s.punti_trasferta),
    gfHome: n(s.gol_fatti_casa), gfAway: n(s.gol_fatti_trasferta),
    gsHome: n(s.gol_subiti_casa), gsAway: n(s.gol_subiti_trasferta),
    penalties: n(s.gol_su_rigore), yellow: n(s.ammonizioni), red: n(s.espulsioni), avgAge: n(s.eta_media),
    streakW: n(s.serie_vittorie), streakD: n(s.serie_pareggi), streakL: n(s.serie_sconfitte),
    topScorers: (s.capocannonieri || []).filter((x) => x?.nome).map((x) => ({ name: x.nome, goals: n(x.gol) })),
    halves: pair([s.gol_fatti_primo_tempo, s.gol_fatti_secondo_tempo], [s.gol_subiti_primo_tempo, s.gol_subiti_secondo_tempo]),
    bands: pair(six(s.gol_fatti_per_fascia), six(s.gol_subiti_per_fascia))
  } : null;
  if (stats) Object.keys(stats).forEach((k) => { if (stats[k] == null) delete stats[k]; });
  const hasStats = stats && Object.entries(stats).some(([k, v]) => (k === 'topScorers' ? v.length : v != null));

  const found = [standing && 'classifica', results.length && 'risultati', hasStats && 'statistiche'].filter(Boolean);
  return { standing, results, stats: hasStats ? stats : null, found, doubts: (data.dubbi || []).filter(Boolean), screens: data.schermate || [], teamFound: !!data.squadra_trovata };
}
