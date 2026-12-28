SET NAMES utf8mb4;
-- Factures et décharges (reçus d'espèces). Le document est figé à sa création : il n'est jamais modifié ni supprimé, seulement annulé.
CREATE TABLE IF NOT EXISTS finance_docs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('facture','decharge') NOT NULL,
  year SMALLINT NOT NULL,
  seq INT NOT NULL,                         -- numérotation continue, par type et par année
  number VARCHAR(24) NOT NULL UNIQUE,
  prospect_id INT NULL,
  client_name VARCHAR(200) NOT NULL,
  doc_date DATE NOT NULL,
  total DECIMAL(14,2) NOT NULL,             -- montant à payer (facture) ou reçu (décharge)
  data JSON NOT NULL,                       -- contenu figé : agence, client, lignes, taxes, paiement
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME NULL,
  cancelled_by INT NULL,
  cancel_reason VARCHAR(300) NULL,
  UNIQUE KEY uq_finance_doc (kind, year, seq),
  INDEX (prospect_id),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL
);
-- Informations légales de l'agence imprimées sur ces documents (une seule ligne)
CREATE TABLE IF NOT EXISTS finance_settings (
  id TINYINT PRIMARY KEY DEFAULT 1,
  data JSON NOT NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);
