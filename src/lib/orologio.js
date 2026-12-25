// Dall'orologio (app «Settimo Gara») agli eventi della scheda gara. A fine
// partita l'orologio mostra un codice QR che apre /orologio#<codice>. Funzioni
// pure: lettura del codice, abbinamento numeri → giocatori, unione.
//
// Il codice, versione 1:  1.261227.G23-9.A57.C66-7-17.Y38-4.D70-4.R80-5
//   1        versione («P1» = prova: si guarda e basta, non si salva niente)
//   261227   giorno della gara, AAMMGG
//   G gol nostro (numero 0 = autogol avversario), A gol avversario,
//   C cambio (esce-entra), Y ammonito, D seconda ammonizione, R espulso
//   45x2     secondo minuto di recupero del primo tempo
// Solo numeri di maglia, mai nomi: il codice si può inquadrare da chiunque.

import { dayIso, toDate } from './format';
import { nuovoId } from './schedaGara';

const TIPI = { G: 'gol', A: 'gol_subito', C: 'sostituzione', Y: 'gialla', D: 'gialla', R: 'rossa' };
const MAX_EVENTI = 80;

/** Il codice letto, o null se non è un codice dell'orologio (o è rovinato: mai metà partita). */
export function leggiCodice(testo) {
  const parti = String(testo || '').replace(/^#/, '').trim().split('.');
  const v = /^(P?)1$/.exec(parti[0] || '');
  const g = /^(\d\d)(\d\d)(\d\d)$/.exec(parti[1] || '');
  if (!v || !g || Number(g[2]) < 1 || Number(g[2]) > 12 || Number(g[3]) < 1 || Number(g[3]) > 31 || parti.length > MAX_EVENTI + 2) return null;
  const eventi = [];
  for (const p of parti.slice(2)) {
    const m = /^([GACYDR])(\d{1,3})(?:x(\d{1,2}))?(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(p);
    if (!m) return null;
    const [, t, min, rec, n, x] = m;
    // Ogni tipo ha i suoi numeri: il cambio due, il gol avversario nessuno.
    if ((t === 'A') !== (n == null) || (t === 'C') !== (x != null)) return null;
    if (Number(min) > 120 || (t !== 'G' && t !== 'A' && !Number(n)) || (t === 'C' && !Number(x))) return null;
    eventi.push({
      type: TIPI[t], minute: Number(min), recupero: Number(rec) || 0,
      number: n == null ? null : Number(n), inNumber: x == null ? null : Number(x),
      ...(t === 'G' && Number(n) === 0 ? { og: true } : {}),
      ...(t === 'D' ? { secondo: true } : {})
    });
  }
  return { prova: !!v[1], giorno: `20${g[1]}-${g[2]}-${g[3]}`, eventi };
}

/** Le gare tra cui scegliere, dalla più vicina al giorno del codice. `oggi`: quelle di quel giorno. */
export function gareVicine(matches, giorno, quante = 6) {
  const t = new Date(`${giorno}T12:00:00`).getTime();
  const ordinate = [...matches].filter((m) => toDate(m.date))
    .sort((a, b) => Math.abs(toDate(a.date).getTime() - t) - Math.abs(toDate(b.date).getTime() - t));
  return { oggi: ordinate.filter((m) => dayIso(m.date) === giorno), vicine: ordinate.slice(0, quante) };
}

/** Righe da controllare, con i nomi già abbinati ai numeri della formazione. */
export function proposteOrologio(eventi, byNumber) {
  const pid = (n) => (n ? byNumber[String(n)] || null : null);
  return eventi.map((e, i) => ({ ...e, key: `o${i}`, playerId: pid(e.number), playerInId: pid(e.inNumber) }));
}

/** Una riga si può salvare: ha tutti i nomi che servono. */
export const rigaPronta = (x) => x.type === 'gol_subito' || !!x.og || (!!x.playerId && (x.type !== 'sostituzione' || (!!x.playerInId && x.playerInId !== x.playerId)));

const stesso = (a, b) => a.type === b.type && (a.type === 'gol_subito'
  || (!!a.og === !!b.og && (a.playerId || null) === (b.playerId || null) && (a.playerInId || null) === (b.playerInId || null)));

/**
 * Aggiunge gli eventi dell'orologio a quelli già in scheda. Rileggendo lo
 * stesso codice si sostituiscono i suoi, non si raddoppiano. Quelli già scritti
 * a mano o dal referto restano, uno per uno (due gol dello stesso giocatore
 * sono due), e prendono il minuto dell'orologio se non ne avevano uno.
 */
export function unisciOrologio(current = [], incoming = []) {
  const base = current.filter((e) => e.source !== 'orologio').map((e) => ({ ...e }));
  const usati = new Set();
  const nuovi = [];
  const abbina = (e, i) => {
    const gia = base.find((b) => !usati.has(b) && stesso(b, e) && (b.minute == null ? i > 0 : i > 1 || b.minute === e.minute));
    if (!gia) return false;
    usati.add(gia);
    if (gia.minute == null) {
      gia.minute = e.minute;
      // L'assist sta subito dopo il suo gol, con lo stesso minuto (vedi assistDi).
      const dopo = base[base.indexOf(gia) + 1];
      if (gia.type === 'gol' && dopo?.type === 'assist' && dopo.minute == null) dopo.minute = e.minute;
    }
    return true;
  };
  // Prima chi ha lo stesso minuto, poi chi non ne ha, poi chi ne ha un altro.
  let restano = incoming;
  [0, 1, 2].forEach((giro) => { restano = restano.filter((e) => !abbina(e, giro)); });
  restano.forEach((e) => nuovi.push({
    id: nuovoId(), type: e.type, minute: e.minute, source: 'orologio',
    ...(e.og ? { og: true } : {}), ...(e.playerId ? { playerId: e.playerId } : {}), ...(e.playerInId ? { playerInId: e.playerInId } : {})
  }));
  return [...base, ...nuovi];
}
