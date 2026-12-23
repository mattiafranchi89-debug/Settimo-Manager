// Mattoni comuni per creare un giocatore. Qui non ci sono (e non devono tornare)
// nomi o date di nascita: questo file finisce nel sito pubblico, leggibile
// senza accesso. La rosa si carica da Importazioni, con un file CSV.

export const slug = (name) =>
  name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');

export const emptyStats = () => ({
  appearances: 0, starts: 0, subs: 0, minutes: 0, goals: 0, assists: 0,
  yellowCards: 0, redCards: 0, avgRating: null, callups: 0, trainingsAttended: 0
});
