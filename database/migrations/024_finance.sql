SET NAMES utf8mb4;
-- Accès Finance : suivi de ce que chaque client doit et a versé, et commissions de l'équipe (rejouable sans risque)
ALTER TABLE users MODIFY role ENUM('admin','responsable_commercial','commercial_sedentaire','commercial_terrain','responsable_communication','responsable_technique','charge_clientele','graphiste','community_manager','photographe','media_buyer','developpeur','recouvrement','finance','client') NOT NULL;
CREATE TABLE IF NOT EXISTS commissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  user_id INT NOT NULL,
  kind ENUM('pourcentage','fixe') NOT NULL,   -- % des paiements reçus à partir d'un mois, ou montant fixe pour un mois
  value DECIMAL(12,2) NOT NULL,
  month CHAR(7) NOT NULL,                     -- AAAA-MM
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_commission (prospect_id, user_id, kind, month),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
