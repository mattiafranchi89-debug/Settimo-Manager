// Il menu della versione del mister. Ruoli e permessi sono quelli di tutti
// (src/lib/permissions.js): qui cambiano solo le voci e dove portano.
import { can } from '../../lib/permissions';

export * from '../../lib/permissions';

const NAV_CLASSIC = [
  { to: '/', label: 'Dashboard', icon: '🏠', all: true },
  { to: '/rosa', label: 'Rosa', icon: '👥', perm: 'players.read' },
  { to: '/allenamenti', label: 'Allenamenti', icon: '🏃', all: true },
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

export const tabsFor = () => TABS_CLASSIC;
export const navFor = (role) => NAV_CLASSIC.filter((i) => i.all || can(role, i.perm));

export const TOOLS = [
  { to: '/importa', label: 'Importazioni', icon: '⬆️', perm: 'players.write', hint: 'Rosa, partite e allenamenti da file' },
  { to: '/registro', label: 'Registro', icon: '📑', perm: 'audit.read', hint: 'Chi ha fatto cosa: pubblicazioni, modifiche, eliminazioni' },
  { to: '/diagnostica', label: 'Diagnostica', icon: '🩺', perm: 'club.manage', hint: 'Stato di Firebase, regole e dati' }
];
