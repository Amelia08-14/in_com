SET NAMES utf8mb4;
-- Date de lancement souhaitée : le client a payé mais veut démarrer sa campagne plus tard.
-- L'équipe reçoit des rappels 7 jours, 3 jours et 1 jour avant, puis le jour même.
ALTER TABLE dossiers ADD COLUMN launch_date DATE NULL AFTER engagement_months;
