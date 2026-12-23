const ATTESA = 6000;

/**
 * Aspetta la conferma del server, ma solo per qualche secondo. Senza rete (o con
 * poco campo) la risposta arriva quando torna la linea, mentre il dato è già in
 * coda sul telefono: lo si dice e si va avanti, invece di lasciare «Salvo…»
 * fermo e la voce registrata due volte. Restituisce l'avviso da mostrare, vuoto
 * se il server ha confermato; un salvataggio rifiutato lancia l'errore.
 */
export async function settled(saving) {
  if (navigator.onLine === false) {
    saving.catch(() => {});
    return 'Senza rete: salvato sul telefono, parte appena torna la linea';
  }
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r('Poca rete: salvato sul telefono, parte appena torna la linea'), ATTESA); });
  try { return await Promise.race([saving.then(() => ''), late]); } finally { clearTimeout(timer); }
}
