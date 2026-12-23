const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'dev-secret-a-changer';

const ROLES = {
  admin: 'Direction (CEO)',
  responsable_commercial: 'Responsable commercial',
  commercial_sedentaire: 'Commercial sédentaire',
  commercial_terrain: 'Commercial terrain',
  responsable_communication: 'Responsable communication',
  responsable_technique: 'Responsable technique',
  charge_clientele: 'Chargé de clientèle',
  graphiste: 'Graphiste',
  community_manager: 'Community manager',
  photographe: 'Photographe / vidéaste',
  media_buyer: 'Media buyer',
  developpeur: 'Développeur (IN DEV)',
  recouvrement: 'Recouvrement',
  finance: 'Finance',
  client: 'Client',
};

const PRODUCTION = ['graphiste', 'photographe', 'developpeur', 'community_manager', 'media_buyer'];
// Poste de chargé de clientèle en veille : la responsable communication est l'interlocutrice des clients.
// Aucune étape n'attend ce poste et il n'est plus attribué. Pour le réactiver : false ici et dans frontend/src/lib/labels.ts
const CC_STANDBY = true;
const COMMERCIAL = ['responsable_commercial', 'commercial_sedentaire', 'commercial_terrain'];

// Rôle principal + rôles supplémentaires (une même personne peut être graphiste et community manager)
function rolesOf(user) {
  const extra = String(user.extra_roles || '').split(',').map((r) => r.trim()).filter((r) => r && ROLES[r] && r !== 'client');
  return [...new Set([user.role, ...extra])];
}

// Le jeton porte le rôle actif : chaque écran et chaque droit suivent ce rôle
function sign(user, role = user.role) {
  return jwt.sign({ id: user.id, role, name: user.name }, SECRET, { expiresIn: '7d' });
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Non authentifié' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expirée' });
  }
}

// allow('admin', 'graphiste') — l'admin a toujours accès
function allow(...roles) {
  return (req, res, next) => {
    if (req.user.role === 'admin' || roles.includes(req.user.role)) return next();
    res.status(403).json({ error: 'Accès refusé pour ce rôle' });
  };
}

module.exports = { sign, auth, allow, rolesOf, ROLES, PRODUCTION, COMMERCIAL, CC_STANDBY };
