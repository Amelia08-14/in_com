SET NAMES utf8mb4;
-- Client en retard de paiement de plus de 7 jours : suspendu, et ses tâches avec lui, jusqu'à réactivation ou annulation.
ALTER TABLE prospects
  ADD COLUMN suspended_at DATETIME NULL,
  ADD COLUMN suspend_grace_until DATE NULL;
ALTER TABLE tasks ADD COLUMN paused TINYINT(1) NOT NULL DEFAULT 0 AFTER progress;
ALTER TABLE dossiers MODIFY status ENUM('signe','paiement_confirme','creation_en_cours','en_attente_validation','modification_demandee','livre','publie','annule') NOT NULL DEFAULT 'signe';
