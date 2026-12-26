import { lazy, useEffect } from 'react';
import { Card, Empty } from '../components/ui';

/**
 * Dopo un rilascio il browser può avere in cache la pagina vecchia, che punta
 * a file non più esistenti. In quel caso ricarica una volta sola, così prende
 * la versione nuova invece di mostrare un errore.
 */
const RELOAD_FLAG = 'sm-chunk-reload';
export const lazyPage = (factory) =>
  lazy(() =>
    factory()
      .then((m) => { sessionStorage.removeItem(RELOAD_FLAG); return m; })
      .catch((err) => {
        // Senza rete ricaricare lascia una pagina bianca: si aspetta la linea.
        if (navigator.onLine === false) return { default: SenzaRete };
        if (!sessionStorage.getItem(RELOAD_FLAG)) {
          sessionStorage.setItem(RELOAD_FLAG, '1');
          window.location.reload();
          return new Promise(() => {}); // la pagina si sta ricaricando
        }
        throw err;
      })
  );

/** Una pagina mai aperta non si può scaricare senza rete: lo dice, e si apre da sola quando torna. */
function SenzaRete() {
  useEffect(() => {
    const riapri = () => window.location.reload();
    if (navigator.onLine) riapri();
    window.addEventListener('online', riapri);
    return () => window.removeEventListener('online', riapri);
  }, []);
  return (
    <Card>
      <Empty title="Sei senza rete">Questa pagina si apre da sola appena torna la linea. Quello che hai salvato è al sicuro sul telefono.</Empty>
    </Card>
  );
}
