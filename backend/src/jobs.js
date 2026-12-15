// Travaux quotidiens lancés par le serveur (server.js), une fois par jour :
// tâches du jour de chaque client et factures des échéances arrivées à leur date.
// Le tableau de bord n'attend donc plus qu'un graphiste ouvre « Mes tâches » pour être à jour.
const { ymd } = require('./util');
const { syncInvoices } = require('./billing');

let lastDay = null;
let running = null;

async function daily() {
  const today = ymd();
  if (lastDay === today) return;
  if (running) return running;
  running = (async () => {
    const { ensureGenerated } = require('./routes/tasks');
    await ensureGenerated();
    await syncInvoices();
    // Plus de 7 jours de retard de paiement : client suspendu, tâches gelées
    await require('./suspension').suspendLate();
    // Calendriers éditoriaux à préparer : rappel au community manager
    await require('./routes/editorial').remindCalendars();
    // Campagnes à lancer bientôt, à la date demandée par le client
    await require('./flow').remindLaunches();
    lastDay = today;
  })().finally(() => { running = null; });
  return running;
}

module.exports = { daily };
