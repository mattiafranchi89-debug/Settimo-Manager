// Nomi corti per griglie ed elenchi stretti: «COGNOME NOME» → «Cognome N.».

const PARTICELLE = new Set(['de', 'di', 'del', 'della', 'dello', 'dei', 'degli', 'da', 'dal', 'dalla', 'lo', 'la', 'li', 'le', 'van', 'von', 'der', 'el', 'al', 'ben', 'san', 'santa']);

/** «D'AMICO LUCA» → «D'Amico Luca». */
export const inNome = (s = '') => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/** Cognome e nome, con i cognomi composti: «DE LUCA MARCO» → De Luca, Marco. */
export function cognomeNome(fullName = '') {
  const t = fullName.trim().split(/\s+/).filter(Boolean);
  let i = 0;
  // Le particelle fanno parte del cognome solo se dopo resta almeno il nome.
  while (i < t.length - 2 && PARTICELLE.has(t[i].toLowerCase())) i++;
  return { cognome: inNome(t.slice(0, i + 1).join(' ')), nome: inNome(t.slice(i + 1).join(' ')) };
}

export function nomeCorto(fullName = '') {
  const { cognome, nome } = cognomeNome(fullName);
  return nome ? `${cognome} ${nome[0]}.` : cognome;
}

/** { id: nome corto }. Due che verrebbero uguali (fratelli, omonimi) si scrivono per esteso. */
export function nomiCorti(players = []) {
  const by = new Map();
  players.forEach((p) => { const k = nomeCorto(p.fullName); by.set(k, [...(by.get(k) || []), p]); });
  const out = {};
  by.forEach((list, k) => list.forEach((p) => { out[p.id] = list.length === 1 ? k : inNome(p.fullName || ''); }));
  return out;
}
