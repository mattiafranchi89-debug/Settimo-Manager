import { useMemo } from 'react';
import Icon from '../components/Icon';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, visibleCallups, orderBy, limit } from '../lib/db';
import { Card, Button, Badge, Empty, Loading } from '../components/ui';
import { CALLUP_STATUS, capitalize, fmtShort, fmtTime, toDate } from '../lib/format';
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
        <div className="lista">
          {callups.map((c) => (
            <button key={c.id} type="button" className="prow" onClick={() => navigate(`/convocazioni/${c.id}`)}>
              <span className="prow__num">{(c.players || []).length}</span>
              <span className="prow__body">
                <span className="prow__name">{c.opponent}</span>
                <span className="prow__meta"><span>{capitalize(fmtShort(c.matchDate))}, {fmtTime(c.matchDate)}</span></span>
              </span>
              <Badge tone={TONE[c.status] || 'grey'}>{CALLUP_STATUS[c.status] || c.status}</Badge>
              <Icon name="dx" size={20} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
