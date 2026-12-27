// Fuseau de l'Algérie pour toutes les dates calculées côté Node (voir db.js pour MySQL)
process.env.TZ = process.env.TZ || 'Africa/Algiers';
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { auth } = require('./auth');

const app = express();
// Derrière Nginx : l'adresse du visiteur arrive dans X-Forwarded-For (utile au limiteur d'essais)
app.set('trust proxy', 'loopback');
app.use(cors({ origin: (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',') }));
app.use(express.json({ limit: '2mb' }));
// Dépôt de fichiers (documents du client) : le fichier arrive brut, son nom et sa catégorie dans l'adresse
app.use('/api/files', express.raw({ type: 'application/octet-stream', limit: process.env.UPLOAD_MAX || '25mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'incom-crm-api' }));

const carts = require('./routes/carts');
app.use('/api', carts.pub); // panier public + suivi (avant core, qui exige l'auth ensuite)
const emailing = require('./routes/emailing');
app.use('/api/emailing', emailing.pub); // désinscription, sans connexion (avant core, qui exige l'auth ensuite)
app.use('/api/public/editorial', require('./routes/editorial').pub); // présentation du calendrier par lien (avant core)
app.use('/api', require('./routes/core')); // public + auth + users + dashboard (applique auth après les routes publiques)
app.use('/api', auth, require('./routes/commercial'));
app.use('/api/dossiers', auth, require('./routes/dossiers'));
app.use('/api/tasks', auth, require('./routes/tasks'));
app.use('/api', auth, require('./routes/support'));
app.use('/api', carts.crm);
app.use('/api/files', auth, require('./routes/files'));
app.use('/api/planning', auth, require('./routes/planning'));
app.use('/api/editorial', auth, require('./routes/editorial'));
app.use('/api/journal', auth, require('./routes/journal'));
app.use('/api/finance', auth, require('./routes/finance').router);
app.use('/api/pilotage', auth, require('./routes/pilotage'));
app.use('/api/emailing', auth, emailing.crm);
app.use('/api', auth, require('./routes/equipe')); // discussion interne et avis sur le CRM

app.use((req, res) => res.status(404).json({ error: 'Route inconnue' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Erreur serveur' });
});

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, () => {
  console.log(`API IN COM sur http://localhost:${PORT}`);
  // Campagnes e-mailing interrompues par un redémarrage : l'envoi reprend
  require('./emailing/service').resumeInterrupted();
});

// Travaux quotidiens, sans attendre qu'un utilisateur ouvre une page : tâches du jour et factures du mois.
// Toutes les 10 minutes ; chaque travail ne s'exécute qu'une fois par jour.
const { daily } = require('./jobs');
daily().catch((e) => console.error('Travaux quotidiens :', e.message));
setInterval(() => daily().catch((e) => console.error('Travaux quotidiens :', e.message)), 10 * 60 * 1000);
