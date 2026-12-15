// Navigation de l'espace par rôle
export type NavItem = { href: string; label: string; icon: string };

const I = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-9 9h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  report: 'M5 3h10l4 4v14H5zM9 12h6M9 16h6M9 8h3',
  deal: 'M3 12l4-4 5 5 4-4 5 5M3 20h18',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  sav: 'M4 5h16v11H8l-4 4z',
  cart: 'M3 4h3l2 11h11l2-8H7M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01',
  folder: 'M3 6h6l2 2h10v11H3z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5-5-5',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  check: 'M4 12l5 5L20 6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  team: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
};

const dash: NavItem = { href: '/dashboard', label: 'Tableau de bord', icon: I.home };
const univers: NavItem = { href: '/dashboard/univers', label: 'Univers', icon: I.globe };
const reporting: NavItem = { href: '/dashboard/reporting', label: 'Reporting', icon: I.report };
const deals: NavItem = { href: '/dashboard/deals', label: 'Deals', icon: I.deal };
const cal: NavItem = { href: '/dashboard/calendrier', label: 'Calendrier', icon: I.cal };
const sav: NavItem = { href: '/dashboard/sav', label: 'SAV', icon: I.sav };
const orders: NavItem = { href: '/dashboard/commandes', label: 'Commandes client', icon: I.cart };
const dossiers: NavItem = { href: '/dashboard/dossiers', label: 'Dossiers clients', icon: I.folder };
const clients: NavItem = { href: '/dashboard/clients', label: 'Clients & quotas', icon: I.users };
const tasks: NavItem = { href: '/dashboard/taches', label: 'Tâches', icon: I.tasks };
const validation: NavItem = { href: '/dashboard/validation', label: 'Validation', icon: I.check };
const gdTeam: NavItem = { href: '/dashboard/equipe-gd', label: 'Équipe graphistes', icon: I.chart };
const myStats: NavItem = { href: '/dashboard/mon-reporting', label: 'Mon reporting', icon: I.chart };
const usersNav: NavItem = { href: '/dashboard/utilisateurs', label: 'Utilisateurs', icon: I.team };
const leads: NavItem = { href: '/dashboard/demandes', label: 'Demandes à rappeler', icon: I.inbox };
const carts: NavItem = { href: '/dashboard/paniers', label: 'Paniers et devis', icon: I.cart };
const team: NavItem = { href: '/dashboard/collaborateurs', label: 'Collaborateurs', icon: I.users };
const site: NavItem = { href: '/dashboard/site', label: 'Site web', icon: I.globe };
const myDossiers: NavItem = { ...dossiers, label: 'Mes dossiers' };
// Agenda & bilan : tâches, rendez-vous et échéances au même endroit, prévu et réalisé
const suivi: NavItem = { href: '/dashboard/suivi', label: 'Suivi de l’équipe', icon: I.report };
const mySuivi: NavItem = { ...suivi, label: 'Ma semaine et rapports' };
const planning: NavItem = { href: '/dashboard/planning', label: 'Agenda & bilan', icon: I.cal };

export const NAV: Record<string, NavItem[]> = {
  admin: [dash, suivi, planning, univers, reporting, deals, cal, dossiers, clients, tasks, validation, gdTeam, sav, orders, carts, leads, team, usersNav, site],
  responsable_commercial: [dash, planning, univers, reporting, deals, cal, carts, leads, dossiers, sav, orders, team],
  commercial_sedentaire: [dash, planning, leads, univers, reporting, deals, cal, carts, sav, orders, team],
  commercial_terrain: [dash, planning, univers, reporting, deals, cal, carts, team],
  responsable_communication: [dash, suivi, planning, dossiers, clients, tasks, validation, gdTeam, sav, team],
  responsable_technique: [dash, suivi, planning, validation, tasks, dossiers, clients, gdTeam, sav, team],
  charge_clientele: [dash, mySuivi, planning, dossiers, validation, clients, sav, team],
  graphiste: [dash, mySuivi, { ...tasks, label: 'Mes tâches' }, planning, myDossiers, { ...clients, label: 'Mes clients' }, { ...validation, label: 'Suivi validation' }, myStats, team],
  photographe: [dash, mySuivi, { ...tasks, label: 'Mes tâches' }, planning, myDossiers, { ...clients, label: 'Mes clients' }, myStats, team],
  developpeur: [dash, mySuivi, { ...tasks, label: 'Mes tâches' }, planning, myDossiers, { ...clients, label: 'Mes clients' }, sav, team],
  media_buyer: [dash, mySuivi, { ...tasks, label: 'Mes tâches' }, planning, myDossiers, { ...clients, label: 'Mes clients' }, team],
  community_manager: [dash, mySuivi, { ...validation, label: 'À valider et publier' }, planning, dossiers, { ...clients, label: 'Mes clients' }, team],
  recouvrement: [dash, planning, { ...dossiers, label: 'Dossiers à encaisser' }, orders, sav, team],
};

// Espace client (/espace-client) : séparé du CRM de l'équipe
export const CLIENT_NAV: NavItem[] = [
  { href: '/espace-client', label: 'Accueil', icon: I.home },
  { href: '/espace-client/demandes', label: 'Mes demandes de devis', icon: I.inbox },
  { href: '/espace-client/projets', label: 'Mes projets', icon: I.folder },
  { href: '/espace-client/a-valider', label: 'À valider', icon: I.check },
  { href: '/espace-client/extras', label: 'Commander un extra', icon: I.cart },
  { href: '/espace-client/support', label: 'Support', icon: I.sav },
  { href: '/espace-client/documents', label: 'Mes documents', icon: I.folder },
  { href: '/espace-client/profil', label: 'Mon profil', icon: I.team },
];

// Anciens liens de notification (/dashboard/...) reçus par un client → page équivalente de son espace
const CLIENT_PATHS: Record<string, string> = {
  dossiers: 'projets', projets: 'projets', validation: 'a-valider', commandes: 'extras', sav: 'support', 'mes-demandes': 'demandes',
};
export function clientLink(link?: string | null) {
  if (!link) return '/espace-client';
  if (link.startsWith('/espace-client')) return link;
  const m = link.match(/^\/(?:dashboard|espace)\/([^/?#]+)/);
  return m && CLIENT_PATHS[m[1]] ? `/espace-client/${CLIENT_PATHS[m[1]]}` : '/espace-client';
}
