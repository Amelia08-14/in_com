export const CAMPAIGN_STATUS: Record<string, [string, string]> = { brouillon: ['Brouillon', 'neutral'], envoi: ['Envoi en cours', 'info'], envoyee: ['Envoyée', 'ok'], arretee: ['Arrêtée', 'warn'] };
export const RECIPIENT_STATUS: Record<string, [string, string]> = { attente: ['En attente', 'neutral'], envoye: ['Envoyé', 'ok'], echec: ['Échec', 'danger'], ignore: ['Ignoré', 'warn'] };
export const AUDIENCE_LABEL: Record<string, string> = { clients_actifs: 'Clients en cours', clients_sans_connexion: 'Clients jamais connectés', clients_tous: 'Tous les clients', prospects: 'Prospects' };
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
