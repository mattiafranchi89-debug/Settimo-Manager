/**
 * Il lavoro non ancora salvato (assenze toccate, lista dei convocati), finché
 * l'app resta aperta: chi esce per sbaglio, o va su WhatsApp e al ritorno trova
 * la pagina ricaricata dal telefono, lo ritrova. Sta solo su questo telefono, è
 * legato all'account e sparisce chiudendo l'app.
 */
import { auth } from './firebase';

const nome = (k) => `sm-bozza:${auth.currentUser?.uid || ''}:${k}`;

export const leggiBozza = (k) => { try { return JSON.parse(sessionStorage.getItem(nome(k))); } catch { return null; } };
export const tieniBozza = (k, v) => { try { sessionStorage.setItem(nome(k), JSON.stringify(v)); } catch { /* navigazione privata: pazienza */ } };
export const togliBozza = (k) => { try { sessionStorage.removeItem(nome(k)); } catch { /* */ } };

/** La lista (o il ritrovo) tenuta sul telefono è diversa da quella salvata? */
export function cambiata(bozza, salvata) {
  const a = bozza?.players;
  const b = salvata?.players || [];
  if (a && (a.length !== b.length || a.some((x) => !b.includes(x)))) return true;
  const l = salvata?.logistics;
  return !!bozza?.logistics && !!l && ['venue', 'venueAddress', 'meetingTime'].some((k) => (bozza.logistics[k] || '') !== (l[k] || ''));
}
