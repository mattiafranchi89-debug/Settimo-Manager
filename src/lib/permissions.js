// Single source of truth for role-based access in the UI.
// The same logic is enforced server-side in firestore.rules — this layer only
// decides what to show. Never rely on it for security.

export const ROLES = {
  admin: 'Amministratore',
  head_coach: 'Allenatore',
  assistant_coach: 'Vice allenatore',
  athletic_trainer: 'Preparatore atletico',
  gk_coach: 'Preparatore portieri',
  team_manager: 'Dirigente accompagnatore',
  sporting_director: 'Direttore sportivo',
  readonly: 'Sola lettura',
  player: 'Giocatore'
};

export const STAFF_ROLES = ['admin', 'head_coach', 'assistant_coach', 'athletic_trainer', 'gk_coach', 'team_manager'];
// Chi lavora sui dati dei giocatori (rosa, presenze, minutaggio, convocazioni,
// avversari). Il preparatore atletico no: vede solo le sedute e il carico sRPE.
const TEAM_ROLES = STAFF_ROLES.filter((r) => r !== 'athletic_trainer');

// permission -> roles allowed
const MATRIX = {
  'club.manage': ['admin'],
  'users.manage': ['admin'],
  'audit.read': ['admin', 'head_coach'],

  // La rosa completa, con infortuni e scadenze, resta allo staff.
  'players.read': [...TEAM_ROLES, 'sporting_director'],
  'players.write': ['admin', 'head_coach', 'team_manager'],
  // Nuovi giocatori: firestore.rules consente di crearli solo all'amministratore.
  'players.create': ['admin'],
  'players.archive': ['admin'],
  'players.delete': ['admin'],
  'events.delete': ['admin', 'head_coach', 'team_manager'],
  'callup.delete': ['admin', 'head_coach'],
  'documents.delete': ['admin', 'team_manager'],
  'players.contacts': ['admin', 'head_coach', 'team_manager'],

  'medical.read': ['admin', 'head_coach'],
  // Infortuni: come in firestore.rules (isMedical).
  'medical.write': ['admin', 'head_coach'],

  'events.write': ['admin', 'head_coach', 'assistant_coach', 'team_manager'],
  'attendance.write': ['admin', 'head_coach', 'assistant_coach', 'gk_coach'],

  // Carico interno (sRPE): lo compila il preparatore atletico dopo le presenze
  // del mister; lo leggono anche allenatore e amministratore.
  'load.read': ['admin', 'head_coach', 'athletic_trainer'],
  'load.write': ['admin', 'athletic_trainer'],

  'callup.draft': ['admin', 'head_coach', 'assistant_coach', 'gk_coach', 'team_manager'],
  'callup.publish': ['admin', 'head_coach'],
  'callup.override': ['admin', 'head_coach'],
  'callup.share': ['admin', 'head_coach', 'team_manager'],

  'lineup.write': ['admin', 'head_coach', 'assistant_coach'],
  // La legge chi compila la distinta (dirigente) e il resto dello staff; i giocatori no.
  'lineup.read': [...TEAM_ROLES, 'sporting_director'],
  'matchstats.write': ['admin', 'head_coach', 'assistant_coach'],

  // Scheda avversari: preparazione della partita, resta allo staff.
  'scouting.read': [...TEAM_ROLES, 'sporting_director'],
  'scouting.write': TEAM_ROLES,

  'documents.write': ['admin', 'team_manager'],
  'finance.read': ['admin', 'team_manager', 'sporting_director'],
  'finance.write': ['admin', 'team_manager']
};

export function can(role, permission) {
  const allowed = MATRIX[permission];
  return Array.isArray(allowed) && allowed.includes(role);
}

export function isStaff(role) {
  return STAFF_ROLES.includes(role);
}

/**
 * Due esperienze distinte. Lo staff gestisce la squadra; il giocatore deve
 * sapere se è convocato, quando si gioca e come sta andando lui: tutto il
 * resto è rumore che allontana dall'app.
 */
const PLAYER_VIEW_ROLES = ['player', 'readonly'];
export const isPlayerView = (role) => PLAYER_VIEW_ROLES.includes(role);

/**
 * Dove va un giocatore che apre il link di una notifica pensato per lo staff
 * («Convocazione pubblicata», «Partita aggiornata», «Migliore in campo»): le
 * pagine di gestione gli rispondevano «Non hai i permessi». Null: nessun cambio.
 */
export function playerRedirect(role, pathname = '/', user = null) {
  if (!isPlayerView(role)) return null;
  if (/^\/convocazioni(\/|$)/.test(pathname)) return '/';
  // «I miei numeri» esiste solo per chi ha una scheda in rosa: un dirigente in
  // sola lettura ci trovava «Account non collegato a un giocatore».
  const senzaScheda = role === 'readonly' && !user?.playerId;
  if (senzaScheda && /^\/io(\/|$)/.test(pathname)) return '/';
  if (/^\/partite\/[^/]+/.test(pathname)) return senzaScheda ? '/' : '/io';
  if (/^\/(partite|allenamenti|evento)(\/|$)/.test(pathname)) return '/calendario';
  return null;
}

/**
 * Vista del preparatore atletico: le sedute e il carico sRPE, nient'altro.
 * Niente rosa, convocazioni, avversari, partite, statistiche di presenze e
 * minutaggio: dei giocatori vede solo i nomi dei presenti da compilare.
 * Le pagine fuori elenco riportano alla Home (vedi main.jsx).
 */
const TRAINER_VIEW_ROLES = ['athletic_trainer'];
export const isTrainerView = (role) => TRAINER_VIEW_ROLES.includes(role);
const TRAINER_PATHS = ['/', '/allenamenti', '/carico', '/impostazioni'];
export const pathAllowed = (role, pathname = '/') => !isTrainerView(role) || TRAINER_PATHS.includes(pathname.replace(/\/+$/, '') || '/');

/**
 * Le pagine del menu, una voce per cosa: lo stesso nome in basso, in «Altro»,
 * nella barra laterale e in cima alla pagina. `icon` è un nome di components/Icon.
 * Le pagine «figlie» (partite, statistiche, comunicati…) restano raggiungibili
 * dalle schede di sezione (vedi SECTIONS) e dai link diretti.
 */
const V = {
  home: { to: '/', label: 'Home', icon: 'home', all: true },
  calendario: { to: '/calendario', label: 'Calendario', icon: 'cal', all: true, group: 'Squadra' },
  allenamenti: { to: '/allenamenti', label: 'Allenamenti', icon: 'watch', all: true, group: 'Squadra' },
  rosa: { to: '/rosa', label: 'Rosa', icon: 'users', perm: 'players.read', group: 'Squadra' },
  squadra: { to: '/squadra', label: 'Squadra', icon: 'users', all: true, group: 'Squadra' },
  campionato: { to: '/campionato', label: 'Campionato', icon: 'cup', all: true, group: 'Squadra' },
  // Per lo staff la sezione contiene anche la scheda dell'avversario e i comunicati.
  avversari: { to: '/campionato', label: 'Campionato e avversari', short: 'Campionato', icon: 'cup', all: true, group: 'Squadra' },
  statistiche: { to: '/statistiche', label: 'Statistiche', icon: 'bars', perm: 'players.read', group: 'Squadra' },
  carico: { to: '/carico', label: 'Carico', icon: 'trend', all: true, group: 'Squadra' },
  numeri: { to: '/io', label: 'I miei numeri', icon: 'bars', all: true, group: 'Squadra' },
  cassa: { to: '/cassa', label: 'Cassa', icon: 'wallet', all: true, group: 'Società' },
  documenti: { to: '/documenti', label: 'Documenti', icon: 'folder', perm: 'documents.write', group: 'Società' },
  account: { to: '/impostazioni', label: 'Account e notifiche', short: 'Account', icon: 'gear', all: true, group: 'Account' },
  impostazioni: { to: '/impostazioni', label: 'Impostazioni', icon: 'gear', all: true, group: 'Account' }
};

/**
 * Menu per ruolo: le prime quattro voci stanno nella barra in basso, le altre in
 * «Altro», senza doppioni. Con quattro voci in tutto «Altro» non serve.
 */
const MENU = {
  admin: ['home', 'calendario', 'rosa', 'statistiche', 'avversari', 'cassa', 'documenti', 'impostazioni'],
  head_coach: ['home', 'allenamenti', 'calendario', 'rosa', 'avversari', 'statistiche', 'cassa', 'account'],
  assistant_coach: ['home', 'calendario', 'rosa', 'statistiche', 'avversari', 'cassa', 'account'],
  gk_coach: ['home', 'calendario', 'rosa', 'statistiche', 'avversari', 'cassa', 'account'],
  team_manager: ['home', 'calendario', 'cassa', 'documenti', 'rosa', 'avversari', 'statistiche', 'account'],
  sporting_director: ['home', 'calendario', 'avversari', 'rosa', 'statistiche', 'cassa', 'account'],
  athletic_trainer: ['home', 'allenamenti', 'carico', 'account'],
  player: ['home', 'calendario', 'squadra', 'numeri', 'campionato', 'cassa', 'account']
};
// Chi legge soltanto (dirigenti, genitori) e non ha una scheda in rosa: «I miei
// numeri» sarebbe una pagina vuota, al suo posto c'è il campionato.
const MENU_SENZA_SCHEDA = ['home', 'calendario', 'squadra', 'campionato', 'cassa', 'account'];

/**
 * Esperienza «classica» (menu e schermate com'erano al 9 ottobre 2026), usata
 * dall'allenatore fino a dicembre 2026. Oggi non la usa nessuno: per tornarci
 * basta rimettere il ruolo in questa lista, per esempio ['head_coach'].
 */
export const CLASSIC_UX_ROLES = [];
export const isClassicUx = (role) => CLASSIC_UX_ROLES.includes(role);

const NAV_CLASSIC = [
  { to: '/', label: 'Home', icon: 'home', all: true },
  { to: '/allenamenti', label: 'Allenamenti', icon: 'watch', all: true },
  { to: '/convocazioni', label: 'Convocazioni', icon: 'clip', all: true },
  { to: '/calendario', label: 'Calendario', icon: 'cal', all: true },
  { to: '/rosa', label: 'Rosa', icon: 'users', perm: 'players.read' },
  { to: '/partite', label: 'Partite', icon: 'ball', all: true },
  { to: '/campionato', label: 'Campionato', icon: 'cup', all: true },
  { to: '/statistiche', label: 'Statistiche', icon: 'bars', all: true },
  { to: '/analisi', label: 'Analisi', icon: 'trend', all: true },
  { to: '/documenti', label: 'Documenti', icon: 'folder', perm: 'documents.write' },
  { to: '/quote', label: 'Quote e multe', icon: 'wallet', perm: 'finance.read' },
  { to: '/cassa', label: 'Cassa', icon: 'wallet', all: true },
  { to: '/importa', label: 'Importazioni', icon: 'up', perm: 'players.write' },
  { to: '/registro', label: 'Registro', icon: 'list', perm: 'audit.read' },
  { to: '/impostazioni', label: 'Impostazioni', icon: 'gear', all: true },
  { to: '/diagnostica', label: 'Diagnostica', icon: 'gear', perm: 'club.manage' }
];

/** Tutte le voci del menu per questo utente, nell'ordine in cui compaiono. */
export function navFor(role, user) {
  const list = isClassicUx(role) ? NAV_CLASSIC
    : (isPlayerView(role) ? (user?.playerId ? MENU.player : MENU_SENZA_SCHEDA) : MENU[role] || ['home', 'calendario', 'campionato', 'cassa', 'account']).map((k) => V[k]);
  return list.filter((i) => i.all || can(role, i.perm));
}

/** Quante voci stanno nella barra: quattro, e il resto in «Altro». */
const IN_BASSO = 4;
export const tabsFor = (role, user) => navFor(role, user).slice(0, IN_BASSO);
export const moreFor = (role, user) => navFor(role, user).slice(IN_BASSO);

/**
 * Schede interne di ogni sezione. Compaiono in cima alla pagina quando la
 * sezione ha più di una scheda visibile per il ruolo.
 */
export const SECTIONS = {
  '/calendario': [
    { to: '/calendario', label: 'Calendario', all: true },
    { to: '/partite', label: 'Partite', perm: 'players.read' },
    { to: '/allenamenti', label: 'Allenamenti', perm: 'players.read' },
    { to: '/convocazioni', label: 'Convocazioni', perm: 'players.read' }
  ],
  // Tutte le statistiche in un posto: dei giocatori, della squadra, il report da condividere.
  '/statistiche': [
    { to: '/statistiche', label: 'Giocatori', perm: 'players.read' },
    { to: '/analisi', label: 'Andamento', perm: 'players.read' },
    // Il report usa presenze e schede gara: solo per chi le gestisce (come nella pagina).
    { to: '/report', label: 'Report', anyPerm: ['attendance.write', 'matchstats.write'] },
    { to: '/carico', label: 'Carico', perm: 'load.read' }
  ],
  '/campionato': [
    { to: '/campionato', label: 'Classifica', all: true },
    { to: '/avversari', label: 'Avversari', perm: 'scouting.read' },
    { to: '/comunicati', label: 'Comunicati', perm: 'scouting.read' }
  ],
  '/cassa': [
    { to: '/cassa', label: 'Riepilogo', all: true },
    { to: '/quote', label: 'Quote e multe', perm: 'finance.read' }
  ]
};

/** La voce di menu a cui appartiene una pagina (per evidenziarla). */
const PARENT = [
  [/^\/(partite|allenamenti|convocazioni|evento|formazioni|presenze|orologio)(\/|$)/, '/calendario'],
  [/^\/(statistiche|analisi|report|carico)(\/|$)/, '/statistiche'],
  [/^\/(avversari|comunicati)(\/|$)/, '/campionato'],
  [/^\/quote(\/|$)/, '/cassa'],
  [/^\/(importa|registro|diagnostica)(\/|$)/, '/impostazioni']
];
export function sectionOf(pathname = '/') {
  for (const [re, root] of PARENT) if (re.test(pathname)) return root;
  return pathname.split('/').slice(0, 2).join('/') || '/';
}

/** Schede visibili per la pagina corrente, solo se sono almeno due. */
export function sectionTabs(pathname, role) {
  if (isClassicUx(role) || isTrainerView(role)) return [];
  const root = sectionOf(pathname);
  const list = (SECTIONS[root] || []).filter((t) => t.all || (t.anyPerm ? t.anyPerm.some((p) => can(role, p)) : can(role, t.perm)));
  return list.length > 1 && list.some((t) => t.to === pathname) ? list : [];
}

/** Strumenti che si usano poche volte l'anno: stanno in Impostazioni. */
export const TOOLS = [
  { to: '/importa', label: 'Importazioni', icon: 'up', perm: 'players.write', hint: 'Rosa, partite e allenamenti da file' },
  { to: '/registro', label: 'Registro', icon: 'list', perm: 'audit.read', hint: 'Chi ha fatto cosa: pubblicazioni, modifiche, eliminazioni' },
  { to: '/diagnostica', label: 'Diagnostica', icon: 'gear', perm: 'club.manage', hint: 'Stato di Firebase, regole e dati' }
];
