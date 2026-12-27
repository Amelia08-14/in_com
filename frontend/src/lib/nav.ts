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
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  money: 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 9v.01M18 15v.01',
  chat: 'M3 5h13v9H8l-3 3v-3H3zM19 9h2v9h-2v3l-3-3h-6',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4l-5.6 3 1.1-6.3L3 9.7l6.2-.9z',
  play: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5v7l6-3.5z',
};

const dash: NavItem = { href: '/dashboard', label: 'Tableau de bord', icon: I.home };
const univers: NavItem = { href: '/dashboard/univers', label: 'Univers', icon: I.globe };
const reporting: NavItem = { href: '/dashboard/reporting', label: 'Reporting', icon: I.report };
const deals: NavItem = { href: '/dashboard/deals', label: 'Deals', icon: I.deal };
const cal: NavItem = { href: '/dashboard/calendrier', label: 'Calendrier', icon: I.cal };
const sav: NavItem = { href: '/dashboard/sav', label: 'SAV', icon: I.sav };
const dossiers: NavItem = { href: '/dashboard/dossiers', label: 'Dossiers clients', icon: I.folder };
const clients: NavItem = { href: '/dashboard/clients', label: 'Clients & quotas', icon: I.users };
const tasks: NavItem = { href: '/dashboard/taches', label: 'Tâches', icon: I.tasks };
const validation: NavItem = { href: '/dashboard/validation', label: 'Validation', icon: I.check };
const usersNav: NavItem = { href: '/dashboard/utilisateurs', label: 'Utilisateurs', icon: I.team };
const team: NavItem = { href: '/dashboard/collaborateurs', label: 'Collaborateurs', icon: I.users };
const site: NavItem = { href: '/dashboard/site', label: 'Site web', icon: I.globe };
const myDossiers: NavItem = { ...dossiers, label: 'Mes dossiers' };
const planning: NavItem = { href: '/dashboard/planning', label: 'Agenda & bilan', icon: I.cal };

// Une page par besoin : « Rapports » réunit le suivi de l'équipe, le bilan et les chiffres ; « Ventes » réunit
// demandes à rappeler, paniers et devis, commandes. Les anciennes adresses restent valables (notifications).
const rapports: NavItem = { href: '/dashboard/suivi', label: 'Rapports', icon: I.report };
const ventes: NavItem = { href: '/dashboard/ventes', label: 'Ventes', icon: I.cart };
const emailing: NavItem = { href: '/dashboard/emailing', label: 'Emailing', icon: I.mail };
const finance: NavItem = { href: '/dashboard/finance', label: 'Finance', icon: I.money };
const myTasks: NavItem = { ...tasks, label: 'Mes tâches' };
const myClients: NavItem = { ...clients, label: 'Mes clients' };

// Équipe communication : discussion interne et avis sur le CRM
const chat: NavItem = { href: '/dashboard/discussion', label: 'Discussion', icon: I.chat };
const avis: NavItem = { href: '/dashboard/avis', label: 'Avis sur le CRM', icon: I.star };
export const COMM_TEAM = ['admin', 'responsable_communication', 'responsable_technique', 'charge_clientele', 'graphiste', 'community_manager', 'photographe', 'media_buyer', 'developpeur'];

export const NAV: Record<string, NavItem[]> = {
  admin: [dash, rapports, finance, dossiers, clients, tasks, validation, univers, reporting, deals, cal, ventes, emailing, sav, team, usersNav, site, chat, avis],
  responsable_commercial: [dash, univers, reporting, deals, cal, ventes, emailing, dossiers, planning, sav, team],
  commercial_sedentaire: [dash, univers, reporting, deals, cal, ventes, planning, sav, team],
  commercial_terrain: [dash, univers, reporting, deals, cal, { ...ventes, label: 'Paniers et devis' }, planning, team],
  responsable_communication: [dash, rapports, univers, dossiers, finance, clients, tasks, validation, { ...ventes, label: 'Devis' }, emailing, sav, team, usersNav, chat, avis],
  responsable_technique: [dash, rapports, validation, tasks, dossiers, clients, sav, team, chat, avis],
  charge_clientele: [dash, rapports, dossiers, validation, clients, sav, team, chat, avis],
  graphiste: [dash, myTasks, { ...validation, label: 'Suivi validation' }, rapports, myDossiers, myClients, team, chat, avis],
  photographe: [dash, myTasks, rapports, myDossiers, myClients, team, chat, avis],
  developpeur: [dash, myTasks, rapports, myDossiers, myClients, sav, team, chat, avis],
  media_buyer: [dash, myTasks, rapports, myDossiers, myClients, team, chat, avis],
  community_manager: [dash, { ...validation, label: 'À valider et publier' }, rapports, dossiers, myClients, team, chat, avis],
  recouvrement: [dash, { ...dossiers, label: 'Dossiers à encaisser' }, { ...ventes, label: 'Commandes client' }, planning, sav, team],
  finance: [dash, { ...finance, label: 'Clients et commissions' }, team],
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
  { href: '/espace-client/guide', label: 'Comment ça marche', icon: I.play },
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
