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
  // Idee per seduta (esercizi e squadre della seduta): documenti in matchFiles, che legge e
  // scrive lo staff (isStaff in firestore.rules). I giocatori non la vedono.
  'training.plan': TEAM_ROLES,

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
  if (/^\/(partite|allenamenti|lavagna|evento)(\/|$)/.test(pathname)) return '/calendario';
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
 * Menu dello staff a gruppi: poche voci, ognuna una sezione con le sue
 * schede interne (vedi SECTIONS). Le pagine «figlie» (partite, statistiche,
 * comunicati…) restano raggiungibili dalle schede e dai link diretti.
 */
const NAV_STAFF = [
  { to: '/', label: 'Home', icon: '🏠', all: true },
  { to: '/calendario', label: 'Calendario', icon: '📅', all: true, group: 'Squadra' },
  { to: '/rosa', label: 'Rosa', icon: '👥', perm: 'players.read', group: 'Squadra' },
  { to: '/campionato', label: 'Campionato', icon: '🏆', all: true, group: 'Squadra' },
  { to: '/statistiche', label: 'Statistiche', icon: '📊', perm: 'players.read', group: 'Squadra' },
  { to: '/cassa', label: 'Cassa', icon: '💶', all: true, group: 'Società' },
  { to: '/documenti', label: 'Documenti', icon: '📁', perm: 'documents.write', group: 'Società' },
  { to: '/impostazioni', label: 'Impostazioni', icon: '⚙️', all: true, group: 'Account' }
];

const NAV_TRAINER = [
  { to: '/', label: 'Home', icon: '🏠', all: true },
  { to: '/allenamenti', label: 'Allenamenti', icon: '🏃', all: true },
  { to: '/carico', label: 'Carico', icon: '📈', all: true },
  { to: '/impostazioni', label: 'Il mio account', icon: '⚙️', all: true }
];

const NAV_PLAYER = [
  { to: '/', label: 'Home', icon: '🏠', all: true },
  { to: '/calendario', label: 'Calendario', icon: '📅', all: true },
  { to: '/squadra', label: 'Squadra', icon: '👥', all: true },
  { to: '/campionato', label: 'Campionato', icon: '🏆', all: true },
  { to: '/io', label: 'Il mio profilo', icon: '🙋', linked: true },
  { to: '/cassa', label: 'Cassa e quote', icon: '🏺', all: true },
  { to: '/impostazioni', label: 'Il mio account', icon: '⚙️', all: true }
];

/** Le cinque voci in fondo allo schermo: le prime quattro più «Altro». */
export const TABS_STAFF = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/calendario', label: 'Calendario', icon: '📅' },
  { to: '/rosa', label: 'Rosa', icon: '👥' },
  { to: '/campionato', label: 'Campionato', icon: '🏆' },
  { to: '/statistiche', label: 'Statistiche', icon: '📊', perm: 'players.read' }
];

const TABS_TRAINER = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/allenamenti', label: 'Allenamenti', icon: '🏃' },
  { to: '/carico', label: 'Carico', icon: '📈' }
];

export const TABS_PLAYER = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/calendario', label: 'Calendario', icon: '📅' },
  { to: '/squadra', label: 'Squadra', icon: '👥' },
  { to: '/io', label: 'Profilo', icon: '🙋' }
];

/**
 * Esperienza «classica» (menu e schermate com'erano al 9 ottobre 2026):
 * richiesta per l'allenatore, che con l'app fa poche cose sempre uguali.
 * Per tornare al menu nuovo basta togliere il ruolo da questa lista.
 */
export const CLASSIC_UX_ROLES = ['head_coach'];
export const isClassicUx = (role) => CLASSIC_UX_ROLES.includes(role);

const NAV_CLASSIC = [
  { to: '/', label: 'Dashboard', icon: '🏠', all: true },
  { to: '/rosa', label: 'Rosa', icon: '👥', perm: 'players.read' },
  { to: '/allenamenti', label: 'Allenamenti', icon: '🏃', all: true },
  { to: '/lavagna', label: 'Idee per seduta', icon: '🧲', perm: 'training.plan' },
  { to: '/convocazioni', label: 'Convocazioni', icon: '📋', all: true },
  { to: '/partite', label: 'Partite', icon: '⚽', all: true },
  { to: '/calendario', label: 'Calendario', icon: '📅', all: true },
  { to: '/campionato', label: 'Campionato', icon: '🏆', all: true },
  { to: '/statistiche', label: 'Statistiche', icon: '📊', all: true },
  { to: '/analisi', label: 'Analisi', icon: '📈', all: true },
  { to: '/documenti', label: 'Documenti', icon: '📁', perm: 'documents.write' },
  { to: '/quote', label: 'Quote e multe', icon: '💶', perm: 'finance.read' },
  { to: '/cassa', label: 'Cassa multe', icon: '🏺', all: true },
  { to: '/importa', label: 'Importazioni', icon: '⬆️', perm: 'players.write' },
  { to: '/registro', label: 'Registro', icon: '📑', perm: 'audit.read' },
  { to: '/impostazioni', label: 'Impostazioni', icon: '⚙️', all: true },
  { to: '/diagnostica', label: 'Diagnostica', icon: '🩺', perm: 'club.manage' }
];

const TABS_CLASSIC = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/allenamenti', label: 'Allenamenti', icon: '🏃' },
  { to: '/convocazioni', label: 'Convocazioni', icon: '📋' },
  { to: '/calendario', label: 'Calendario', icon: '📅' }
];

export const tabsFor = (role) => (isPlayerView(role) ? TABS_PLAYER : isTrainerView(role) ? TABS_TRAINER : isClassicUx(role) ? TABS_CLASSIC : TABS_STAFF)
  .filter((t) => !t.perm || can(role, t.perm));

export const NAV = NAV_STAFF;

export function navFor(role, user) {
  const list = isPlayerView(role) ? NAV_PLAYER : isTrainerView(role) ? NAV_TRAINER : isClassicUx(role) ? NAV_CLASSIC : NAV_STAFF;
  return list.filter((i) => (i.linked ? !!user?.playerId : i.all || can(role, i.perm)));
}

/**
 * Schede interne di ogni sezione. Compaiono in cima alla pagina quando la
 * sezione ha più di una scheda visibile per il ruolo.
 */
export const SECTIONS = {
  '/calendario': [
    { to: '/calendario', label: 'Agenda', all: true },
    { to: '/partite', label: 'Partite', perm: 'players.read' },
    { to: '/allenamenti', label: 'Allenamenti', perm: 'players.read' },
    { to: '/lavagna', label: 'Idee per seduta', perm: 'training.plan' },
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
    { to: '/quote', label: 'Movimenti', perm: 'finance.read' }
  ]
};

/** La voce di menu a cui appartiene una pagina (per evidenziarla). */
const PARENT = [
  [/^\/(partite|allenamenti|lavagna|convocazioni|evento|formazioni|orologio)(\/|$)/, '/calendario'],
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
  { to: '/importa', label: 'Importazioni', icon: '⬆️', perm: 'players.write', hint: 'Rosa, partite e allenamenti da file' },
  { to: '/registro', label: 'Registro', icon: '📑', perm: 'audit.read', hint: 'Chi ha fatto cosa: pubblicazioni, modifiche, eliminazioni' },
  { to: '/diagnostica', label: 'Diagnostica', icon: '🩺', perm: 'club.manage', hint: 'Stato di Firebase, regole e dati' }
];
