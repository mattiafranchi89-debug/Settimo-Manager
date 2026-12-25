import { useMemo } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { limit, useCollection, where } from '../lib/db';
import { Alert, Button, Card, Empty, Loading } from '../components/ui';
import { Riga } from '../components/Foglio';
import { capitalize, fmtDay, fmtShort } from '../lib/format';
import { useTestata } from '../lib/testata';
import { gareVicine, leggiCodice } from '../lib/orologio';

/**
 * Dove porta il codice QR dell'orologio. Se quel giorno c'è una gara sola si va
 * dritti alla sua scheda, altrimenti si sceglie. Qui non si salva niente: gli
 * eventi si controllano e si confermano nella scheda gara.
 */
export default function Orologio() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const codice = useMemo(() => leggiCodice(hash), [hash]);
  useTestata('Dall\'orologio', codice ? capitalize(fmtDay(`${codice.giorno}T12:00:00`)) : '', { indietro: '/partite' });
  const q = useMemo(() => [where('type', '==', 'match'), limit(150)], []);
  const { data: matches, ready, error } = useCollection('events', q, !!codice);

  if (!codice) {
    return (
      <Card>
        <Empty title={hash ? 'Codice non leggibile' : 'Inquadra il codice dell\'orologio'} action={<Button variant="secondary" onClick={() => navigate('/partite')}>Vai alle partite</Button>}>
          {hash ? 'Mancano dei pezzi: inquadra di nuovo il QR, tenendo fermo il telefono.' : 'A fine gara Settimo Gara mostra un QR: aprilo con la fotocamera del telefono.'}
        </Empty>
      </Card>
    );
  }
  if (error) return <Alert level="error">Lettura del calendario non riuscita: {error.code || error.message}</Alert>;
  if (!ready) return <Loading />;

  const { oggi, vicine } = gareVicine(matches, codice.giorno);
  const stato = { orologio: hash };
  if (oggi.length === 1 && !codice.prova) return <Navigate to={`/partite/${oggi[0].id}`} state={stato} replace />;
  const lista = oggi.length > 1 && !codice.prova ? oggi : vicine;

  return (
    <>
      {codice.prova ? <Alert level="info">È una prova: scegli una gara qualsiasi, non viene salvato niente.</Alert>
        : !oggi.length && <Alert level="warn">Quel giorno in calendario non c'è nessuna gara. Scegli tu quella giusta.</Alert>}
      <h2 className="sez">Di quale gara sono?</h2>
      {lista.length ? (
        <div className="lista">
          {lista.map((m) => (
            <Riga key={m.id} icon="ball" title={m.home === false ? `${m.opponent} (T)` : m.opponent}
              sub={[capitalize(fmtShort(m.date)), m.competition, m.scoreHome != null && `${m.scoreHome}-${m.scoreAway}`].filter(Boolean).join(' · ')}
              onClick={() => navigate(`/partite/${m.id}`, { state: stato })} />
          ))}
        </div>
      ) : <Card><Empty title="Calendario vuoto">Aggiungi prima la partita, poi inquadra di nuovo il codice.</Empty></Card>}
    </>
  );
}
