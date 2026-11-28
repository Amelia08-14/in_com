SET NAMES utf8mb4;
-- Retours des responsables (novembre 2026) :
-- offres renommées, accès client automatique, numéros de contrat, documents dans le CRM (plus de Drive),
-- échéancier mensuel des paiements, et fin du profil Responsable technique (fusionné dans Responsable communication).

-- ───────── 1. Les trois offres : Visibilité, Fidélisation, Croissance ─────────
ALTER TABLE offers
  ADD COLUMN tagline VARCHAR(160) NULL AFTER name,      -- ex. « Faire connaître son entreprise »
  ADD COLUMN objective VARCHAR(255) NULL AFTER pitch;   -- ex. « Objectif : exister et être visible… »

UPDATE offers SET name='Visibilité', tagline='Faire connaître son entreprise',
  pitch='Être présent sur les réseaux sociaux, développer sa visibilité et donner une image professionnelle à son activité.',
  objective='Exister et être visible auprès de ses prospects.' WHERE code='essentiel';
UPDATE offers SET name='Fidélisation', tagline='Créer une relation durable avec ses clients',
  pitch='Animer sa communauté, maintenir le contact, renforcer la confiance et inciter les clients à revenir.',
  objective='Transformer son audience en clientèle fidèle.' WHERE code='pro';
UPDATE offers SET name='Croissance', tagline='Développer son chiffre d’affaires',
  pitch='Déployer une stratégie de communication et d’acquisition pour attirer de nouveaux clients, générer des opportunités et développer les ventes.',
  objective='Transformer la communication en levier de croissance.' WHERE code='premium';

-- Les titres de dossiers et les lignes de devis reprennent le nouveau nom
UPDATE dossiers SET title = REPLACE(REPLACE(REPLACE(title, 'Formule Essentiel', 'Formule Visibilité'), 'Formule Pro', 'Formule Fidélisation'), 'Formule Premium', 'Formule Croissance');
UPDATE cart_items SET label = REPLACE(REPLACE(REPLACE(label, 'Formule Essentiel', 'Formule Visibilité'), 'Formule Pro', 'Formule Fidélisation'), 'Formule Premium', 'Formule Croissance') WHERE kind='offer';

-- ───────── 2. Accès client créé automatiquement ─────────
ALTER TABLE users
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER password_hash,   -- accès temporaire : nouveau mot de passe exigé
  ADD COLUMN last_login_at DATETIME NULL AFTER preferences;

-- ───────── 3. Numéro de contrat ─────────
-- Attribué automatiquement à la signature (dernier numéro + 1) ; les contrats déjà signés se saisissent à la main.
ALTER TABLE dossiers ADD COLUMN contract_no INT NULL AFTER id, ADD UNIQUE KEY uq_contract_no (contract_no);

-- ───────── 4. Documents du client, déposés dans le CRM ─────────
CREATE TABLE IF NOT EXISTS client_files (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NULL,                    -- NULL : déposé pendant une signature, rattaché ensuite
  dossier_id INT NULL,
  category VARCHAR(20) NOT NULL DEFAULT 'document',   -- contrat, charte, logo, photo, document
  name VARCHAR(200) NOT NULL,
  mime VARCHAR(120) NULL,
  size INT NOT NULL DEFAULT 0,
  path VARCHAR(255) NOT NULL,              -- chemin dans le dossier de stockage du serveur
  uploaded_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (prospect_id), INDEX (dossier_id),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

-- ───────── 5. Échéancier : une facture par mois, à la même date ─────────
CREATE TABLE IF NOT EXISTS dossier_invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  seq INT NOT NULL,                        -- 1re, 2e… échéance du contrat
  number VARCHAR(30) NOT NULL,
  label VARCHAR(160) NOT NULL,
  due_date DATE NOT NULL,
  amount INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice (dossier_id, seq),
  INDEX (due_date),
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE
);

-- ───────── 6. Fin du profil Responsable technique ─────────
-- Ses missions (validation interne, réattribution, attribution des graphistes, statistiques) passent au Responsable communication.
UPDATE users SET role='responsable_communication' WHERE role='responsable_technique';
UPDATE users SET extra_roles = NULLIF(TRIM(BOTH ',' FROM REPLACE(CONCAT(',', extra_roles, ','), ',responsable_technique,', ',responsable_communication,')), '')
  WHERE FIND_IN_SET('responsable_technique', extra_roles);
-- Rôle supplémentaire identique au rôle principal : retiré
UPDATE users SET extra_roles = NULLIF(TRIM(BOTH ',' FROM REPLACE(CONCAT(',', extra_roles, ','), ',responsable_communication,', ',')), '')
  WHERE role='responsable_communication' AND FIND_IN_SET('responsable_communication', extra_roles);
UPDATE IGNORE client_assignments SET role='responsable_communication' WHERE role='responsable_technique';
DELETE FROM client_assignments WHERE role='responsable_technique';
ALTER TABLE users MODIFY role ENUM(
  'admin','responsable_commercial','commercial_sedentaire','commercial_terrain','responsable_communication',
  'charge_clientele','graphiste','community_manager','photographe','media_buyer','developpeur','recouvrement','client') NOT NULL;
