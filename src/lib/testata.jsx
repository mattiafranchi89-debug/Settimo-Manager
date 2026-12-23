import { createContext, useContext, useLayoutEffect } from 'react';

/**
 * Titolo nella testata per le pagine «interne» (una gara, una convocazione, la
 * scheda gara…): al posto dello stemma compaiono la freccia per tornare
 * indietro e il nome della pagina, così il contenuto parte più in alto.
 */
const TestataCtx = createContext(() => {});
export const TestataProvider = TestataCtx.Provider;

/**
 * `indietro`: dove porta la freccia se non c'è una pagina precedente nell'app.
 * `lavoro`: pagina in cui si compila qualcosa; la barra in basso lascia il posto
 * al pulsante che chiude il lavoro (classe `azioni`).
 */
export function useTestata(titolo, sotto = '', { indietro = '/', lavoro = false } = {}) {
  const set = useContext(TestataCtx);
  useLayoutEffect(() => {
    set(titolo ? { titolo, sotto, indietro, lavoro } : null);
    return () => set(null);
  }, [set, titolo, sotto, indietro, lavoro]);
}
