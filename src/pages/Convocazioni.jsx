import { useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, visibleCallups, orderBy, limit } from '../lib/db';
import { Card, Button, Badge, Empty, Loading, ConfirmDialog, useToast } from '../components/ui';
import { deleteOne } from '../lib/remove';
import { audit } from '../lib/db';
import { errorText } from './Rosa';
import { CALLUP_STATUS, fmtShort, fmtTime, toDate } from '../lib/format';
import { can } from '../lib/permissions';

const TONE = {
  bozza: 'grey', da_revisionare: 'orange', pubblicata: 'green', condivisa: 'green',
  parzialmente_confermata: 'orange', completamente_confermata: 'green', chiusa: 'grey', annullata: 'red'
};

export default function Convocazioni() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canDraft = can(user?.role, 'callup.draft');
  // Chi non le prepara vede solo quelle inviate: filtro per stato e ordine in memoria, senza indici da creare.
  const q = useMemo(() => (canDraft ? [orderBy('matchDate', 'desc'), limit(40)] : visibleCallups(user?.role)), [canDraft, user?.role]);
  const { data, loading } = useCollection('callups', q);
  const callups = useMemo(() => [...data].sort((a, b) => (toDate(b.matchDate)?.getTime() || 0) - (toDate(a.matchDate)?.getTime() || 0)), [data]);
  const canDelete = can(user?.role, 'callup.delete');
  const [removing, setRemoving] = useState(null);
  const toast = useToast();

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div><h1>Convocazioni</h1><p>{callups.length} {callups.length === 1 ? 'convocazione' : 'convocazioni'} in archivio</p></div>
        {canDraft && <Button icon="plus" size="sm" onClick={() => navigate('/convocazioni/nuova')}>Nuova</Button>}
      </div>

      {callups.length === 0 ? (
        <Card><Empty title="Nessuna convocazione"
          action={canDraft && <Button onClick={() => navigate('/convocazioni/nuova')}>Prepara la prima convocazione</Button>}>
          Da qui prepari la lista e generi il messaggio WhatsApp per il gruppo.
        </Empty></Card>
      ) : (
        <div className="plist">
          {callups.map((c) => {
            const total = (c.players || []).length;
            return (
              <div key={c.id} className="prow">
                <span className="prow__num" onClick={() => navigate(`/convocazioni/${c.id}`)} style={{ cursor: 'pointer' }}>{total}</span>
                <span className="prow__body" onClick={() => navigate(`/convocazioni/${c.id}`)} style={{ cursor: 'pointer' }}>
                  <span className="prow__name">vs {c.opponent}</span>
                  <span className="prow__meta">
                    <span>{fmtShort(c.matchDate)} {fmtTime(c.matchDate)}</span>
                    {c.version > 1 && <span>v{c.version}</span>}
                  </span>
                </span>
                <Badge tone={TONE[c.status] || 'grey'}>{CALLUP_STATUS[c.status] || c.status}</Badge>
                {canDelete && <button className="iconbtn" aria-label="Elimina convocazione" onClick={() => setRemoving(c)}><Icon name="trash" size={20} /></button>}
              </div>
            );
          })}
        </div>
      )}

      {removing && (
        <ConfirmDialog
          title="Eliminare la convocazione?"
          destructive
          confirmLabel="Elimina"
          message={`Convocazione contro ${removing.opponent} con ${(removing.players || []).length} giocatori. Sparisce anche lo storico delle versioni. La partita resta in calendario.`}
          onConfirm={async () => {
            try {
              await deleteOne('callups', removing.id);
              await audit(user, 'callup.delete', removing.id, { opponent: removing.opponent });
              toast('Convocazione eliminata');
            } catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
