import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useClub, updateDocument, serverTimestamp, audit, where, getDocs, collection } from '../lib/db';
import { query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { ConfirmDialog, useToast } from './ui';
import { fmtShort, toDate } from '../lib/format';
import { deleteEventCascade } from '../lib/remove';
import { errorText } from '../pages/Rosa';

/** Seduta futura creata dal calendario automatico (non ancora annullata). */
export const autoFuture = (s, now = new Date()) => !!s?.auto && !s.cancelled && toDate(s.date) > now;

/** C'è un'altra seduta valida nello stesso giorno? */
async function hasTwin(s) {
  const from = new Date(toDate(s.date)); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 1);
  const snap = await getDocs(query(collection(db, 'events'), where('date', '>=', from), where('date', '<', to)));
  return snap.docs.some((d) => d.id !== s.id && d.data().type === 'training' && !d.data().cancelled);
}

/**
 * Conferma per togliere una seduta. Una seduta futura del calendario automatico,
 * eliminata, verrebbe ricreata il giorno dopo (si rigenera dopo l'ultima in
 * calendario): si annulla, così resta il segno e non torna. Un doppione (stesso
 * giorno di un'altra seduta) invece si elimina davvero: il giorno resta occupato.
 */
export default function EliminaSeduta({ seduta, onDone, onClose }) {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const [cancel, setCancel] = useState(autoFuture(seduta) ? null : false);
  useEffect(() => {
    if (cancel !== null) return undefined;
    let alive = true;
    hasTwin(seduta).then((twin) => alive && setCancel(!twin)).catch(() => alive && setCancel(true));
    return () => { alive = false; };
  }, [cancel, seduta]);
  if (cancel === null) return null;

  return cancel ? (
    <ConfirmDialog
      title="Annullare la seduta?" destructive confirmLabel="Annulla seduta"
      message={`Allenamento del ${fmtShort(seduta.date)}, creato dal calendario automatico: se lo elimino viene ricreato. Lo segno come annullato: resta in calendario barrato e i giocatori ricevono l'avviso. Si può ripristinare dalla seduta.`}
      onConfirm={async () => {
        try {
          await updateDocument('events', seduta.id, { cancelled: true, date: seduta.date, updatedAt: serverTimestamp() });
          await audit(user, 'training.cancel', seduta.id, {});
          toast('Seduta annullata');
        } catch (e) { toast(errorText(e), 'error'); }
      }}
      onClose={onClose} />
  ) : (
    <ConfirmDialog
      title="Eliminare la seduta?" destructive confirmLabel="Elimina"
      message={`Allenamento del ${fmtShort(seduta.date)}. Verranno rimosse anche le presenze registrate. L'operazione non è reversibile.`}
      onConfirm={async () => {
        try {
          await deleteEventCascade(seduta.id, { role: user?.role, season: club.season });
          await audit(user, 'training.delete', seduta.id, {});
          toast('Seduta eliminata');
          onDone?.();
        } catch (e) { toast(e.code ? errorText(e) : e.message, 'error'); }
      }}
      onClose={onClose} />
  );
}
