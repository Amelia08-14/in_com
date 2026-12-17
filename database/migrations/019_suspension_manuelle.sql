SET NAMES utf8mb4;
-- Suspension décidée par un responsable (client qui ne répond pas, contenus non reçus) : le motif la distingue
-- d'une suspension automatique pour retard de paiement, qui n'en a pas.
ALTER TABLE prospects ADD COLUMN suspend_reason VARCHAR(400) NULL AFTER suspended_at;
